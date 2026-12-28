import {readFileSync} from 'node:fs'
import {loadMono3D,pixelBytes,workBytes} from '../../lib/mono3d.js'
import {createMeshStage} from '../../lib/stage-mesh.js'
import {transform} from '../../lib/matrix.js'
import {groups} from '../../examples/characters/misa-eye-v3/model.mjs'
import {trainingPair} from '../../examples/stage-mesh/scene.js'
import {eyeWorldPoses} from '../character-lod-preview.mjs'
import {plane} from '../playback-fixtures.mjs'

const module=new WebAssembly.Module(readFileSync(new URL('../../assets/mono3d.wasm',import.meta.url)))
const pose=i=>{const b=eyeWorldPoses(i);return new Float32Array(b.buffer,b.byteOffset,b.length/4)}
const hello=pose(0),jog=pose(900)
export async function stageFixture(actors,scale){
  const start=4096,end=65536,out=end+workBytes(2),pages=Math.ceil((out+pixelBytes)/65536)
  const renderer=await loadMono3D(module,new WebAssembly.Memory({initial:pages,maximum:pages}),end,out)
  const ctx=plane(),scene=trainingPair(groups,hello,jog,{actors,distance:.08})
  if(actors===2)scene.layers[1].offsetMs=35000/60
  const samples=Buffer.from(renderer.memory.buffer,end,scale===1?pixelBytes:workBytes(scale))
  return {scene,ctx,samples,
    open:(extra={})=>createMeshStage(ctx,{renderer,start,end,...scene,scale,...extra}),
    frame(i){
      scene.camera.matrix=transform(0,-1,-5.6,0,i===1?1e-9:i*Math.PI/75)
      return {elapsedMs:i*1000/60}
    }}
}
