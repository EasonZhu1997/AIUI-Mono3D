// Cross-module acceptance. Run after lib/depth-pass.js has been integrated.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {loadMono3D,pixelBytes,workBytes} from '../lib/mono3d.js'
import {createDepthPass} from 'aiui-mono3d/depth-pass'
import {createMeshBatch,createMeshStage} from 'aiui-mono3d/stage/mesh'
import {transform} from '../lib/matrix.js'
import {staticMeshes} from '../examples/stage-lab/static-batch.js'
import {hurdle} from '../examples/stage-lab/hurdle.js'
import {groups} from '../examples/characters/misa-eye-v3/model.mjs'
import {trainingPair} from '../examples/stage-mesh/scene.js'
import {eyeWorldPoses} from './character-lod-preview.mjs'
import {plane} from './playback-fixtures.mjs'

const core=new WebAssembly.Module(readFileSync(new URL('../assets/mono3d.wasm',import.meta.url)))
const scratch=65536,out=scratch+workBytes(2),pages=Math.ceil((out+pixelBytes)/65536)
const arena={start:16384,end:scratch}
const motion=i=>{const b=eyeWorldPoses(i);return new Float32Array(b.buffer,b.byteOffset,b.length/4)}
const {layers,camera}=trainingPair(groups,motion(0),motion(900),{distance:.09})
const {matrix,focal}=camera
const lighting={ambient:.6,space:'eye',lights:[[0,.8,1,.6]]}
const outline={green:222,jump:.04,clip:[12,16,450,300]}
function snapshot(r,scale){
  return Buffer.concat([r.pixels,new Uint8Array(r.memory.buffer,scratch,scale===1?pixelBytes:workBytes(2))])
}
for(const scale of [1,2]){
  test('one pass for dynamic mesh batch, original static plan, segment and tube at '+scale+'x',async()=>{
    const renderer=await loadMono3D(core,new WebAssembly.Memory({initial:pages,maximum:pages}),scratch,out)
    const pass=createDepthPass(renderer,{capacity:1738})
    const settings={scale,lighting,outline,focal}
    const prop=staticMeshes(renderer,hurdle(),{start:4096,end:8192,batch:true})
    const actors=layers.map(({mesh,material})=>({mesh,material}))
    const poses=layers.map(({track},i)=>track.sample(i*52))
    let begins=0,finishes=0,prior
    const begin=renderer.begin.bind(renderer),finish=renderer.finish.bind(renderer)
    renderer.begin=s=>{begins++;begin(s)}
    renderer.finish=()=>{finishes++;return finish()}
    for(const batch of [false,true]){
      const group=createMeshBatch(renderer,actors,{...arena,batch})
      pass.renderPose(null,null,null,p=>{
        group.draw(matrix,focal,p,poses)
        prop.draw(matrix,focal)
        p.segment({vertices:8192,from:[-.8,1.12,.5],to:[.8,1.12,-.5],green:241,width:.035},matrix,focal)
        p.tube({vertices:8192,from:[-.8,.66,-.5],to:[.8,.66,.5],green:224,width:.045},matrix,focal)
      },settings)
      const result=snapshot(renderer,scale)
      if(prior)assert(result.equals(prior))
      assert(renderer.pixels.some(Boolean))
      prior=result
      assert.equal(group.stats().draws,batch?1:2)
      group.dispose()
    }
    assert.deepEqual([begins,finishes],[2,2])
    const same=plane(),opts={renderer,pass,camera,layers,scale,lighting,outline,batch:true,...arena}
    const together=createMeshStage(same,opts)
    together.draw({elapsedMs:350})
    const shape=snapshot(renderer,scale)
    assert.equal(together.stats().batch.draws,1)
    const smaller=createDepthPass(renderer,{capacity:869})
    const split=createMeshStage(same,{...opts,pass:smaller})
    split.draw({elapsedMs:350})
    assert.equal(split.stats().batch.splits.vertices,1)
    assert.equal(split.stats().batch.draws,2)
    assert(snapshot(renderer,scale).equals(shape))
    assert.equal(same.flushes,2)
    const group=createMeshBatch(renderer,actors,arena)
    assert.throws(()=>pass.renderPose(null,null,null,p=>group.draw(matrix,focal+1,p,poses),settings),/mismatch/)
    assert.equal(renderer.scale,0)
    group.dispose()
    together.dispose()
    split.dispose()
    smaller.dispose()
    pass.dispose()
  })
}
