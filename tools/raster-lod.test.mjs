import assert from 'node:assert/strict'
import test from 'node:test'
import {buildLodLevels,reducePatch,selectLod} from '../lib/lod.js'
import {groups} from '../examples/characters/misa-eye-v3/model.mjs'
import {inspectCharacter} from '../lib/character.js'
import {buildCharacterLevels,eyeLodTiers as tiers} from './character-lod.mjs'
import {packModel} from '../examples/characters/misa-360/model.mjs'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {eyeKernel} from './playback-fixtures.mjs'
import {depth} from './raster-transfer-fixtures.mjs'
import {verifyLodSweep} from './raster-lod-sweep.mjs'

test('22 by 22 offline patch respects the face floor and warmed CPU budget',()=>{
  const xyz=[],indices=[],n=22
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const i=y*n+x
    xyz.push(x,y,.01*Math.sin(x+3*y))
    if(x&&y)indices.push(i-n-1,i-n,i,i-n-1,i,i-1)
  }
  assert.equal(indices.length/3,882)
  const usage=process.threadCpuUsage??process.cpuUsage
  const cpu=[],wall=[]
  for(let i=-3;i<7;i++){
    const c=usage(),t=performance.now()
    const {indices:out}=reducePatch(xyz,indices,441)
    const dt=performance.now()-t,{user,system}=usage(c)
    assert.equal(out.length/3,441)
    if(i>=0){cpu.push((user+system)/1000);wall.push(dt)}
  }
  const median=a=>a.slice().sort((x,y)=>x-y)[3]
  console.log(JSON.stringify({faces:441,cpu,wall,medianCpuMs:median(cpu),medianWallMs:median(wall)}))
  // Local regression limits for this fixture. CPU excludes scheduler stalls.
  assert(median(cpu)<=40,'offline LOD median CPU exceeded 40 ms')
  assert(median(wall)<=250,'offline LOD median elapsed time exceeded 250 ms')
})

test('projected area chooses prebuilt tiers with a dead band in both directions',()=>{
  const patch={xyz:[0,0,0,1,0,0,0,1,0],indices:[0,1,2]}
  const levels=buildLodLevels([patch],tiers)
  let current=0
  const choices=[6000,4096,4097,1600,2299,2304,5183,5184,0,9900].map(area=>
    current=selectLod(levels,area,current))
  assert.deepEqual(choices,[0,1,1,2,2,1,1,0,2,0])
  for(const area of [-1,Infinity,NaN])assert.throws(()=>selectLod(levels,area),RangeError)
  assert.throws(()=>selectLod(levels,1,3),RangeError)
  for(const bad of [[...tiers].reverse(),[{...tiers[0],ratio:1}],[{...tiers[0],enter:5200}],
    [{...tiers[0],maxPlaneError:-1}],[{...tiers[0],maxPlaneError:NaN}]])
    assert.throws(()=>buildLodLevels([patch],bad),RangeError)
})

function levelsForEye(){
  const levels=JSON.parse(JSON.stringify(buildCharacterLevels(groups,tiers)))
  const actors=levels.map(({groups:parts})=>{
    const {vertices,idx}=inspectCharacter(parts)
    // Private stock instances accept the mesh before init(). R2/B masks
    // depend on topology and are never used on a reduced mesh.
    const wasm=eyeKernel('misa-eye-v3'),bytes=packModel(vertices,idx)
    assert.equal(wasm.present,undefined)
    assert(bytes.length<=153600-8192)
    new Uint8Array(wasm.memory.buffer,8192,bytes.length).set(bytes)
    return new Misa360(wasm)
  })
  return {levels,actors}
}

test('480×352 eye-v3 switching isolates the extra change at identical pose, zoom and camera',()=>{
  const {levels,actors}=levelsForEye(),stock=new Misa360(eyeKernel('misa-eye-v3'))
  verifyLodSweep(levels,(args,last,next)=>{
    const now=actors[next].frame(...args),reference=stock.frame(...args)
    if(!next)assert(depth(actors[0].wasm).equals(depth(stock.wasm)))
    const same=next!==last?actors[last].frame(...args):null
    return {now,reference,same}
  })
})
