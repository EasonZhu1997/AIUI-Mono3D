import test from 'node:test'
import assert from 'node:assert/strict'
import {transform} from '../../lib/matrix.js'
import {blendRigidPose} from '../../lib/rigid-blend.js'
import {characterABI,loadCharacter,misaSlots} from '../../lib/character.js'
import {SceneCamera} from '../../lib/camera.js'
import {groups} from '../../examples/characters/misa-eye-v3/model.mjs'
import {gymAssets} from '../../examples/characters/misa-gym/source.mjs'
import {gymTracks} from '../../examples/characters/misa-gym/tracks.js'
import {packCharacter,packMotions,digest} from '../character.mjs'
import {bakeMotion} from './bake.mjs'
import {wave} from './wave.mjs'

const xyz=(m,i)=>[3,7,11].map(k=>m[12*i+k])
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const near=(a,b)=>assert(distance(a,b)<3e-7,JSON.stringify([a,b]))
const row=(bytes,i=0)=>Array.from({length:336},(_,k)=>bytes.readFloatLE(1344*i+4*k))
function straight(length=.75){
  const pose=Array.from({length:28},()=>transform())
  for(const root of [9,16,21,24]){
    pose[root-1]=transform(0,-1)
    pose[root-2]=transform(0,-1-length)
  }
  for(const i of [3,4,5,6,10,11,12,13,26,27])pose[i]=transform(.03,-1-length-.08,.04)
  return Float32Array.from(pose.flat())
}
const motion={id:'probe',fps:60,count:2,poseKey:()=>straight()}
function solve(rule,pose=straight()){
  const baked=bakeMotion({...motion,poseKey:()=>pose,constraints:()=>[rule]})
  return row(baked.bytes)
}

test('both arms and legs reach mirrored targets, rotate bones and carry fingers and thumbs',()=>{
  const input=straight(),original=input.slice()
  const rules=['arm.R','arm.L','leg.R','leg.L'].map((chain,i)=>({
    chain,target:[0,-1,.4],pole:[i%2?1:-1,0,0]
  }))
  const pose=row(bakeMotion({...motion,poseKey:()=>input,constraints:()=>rules}).bytes)
  assert.deepEqual(input,original)
  for(const [i,root] of [9,16,21,24].entries()){
    const a=xyz(pose,root),b=xyz(pose,root-1),c=xyz(pose,root-2)
    near(c,rules[i].target)
    assert(b[0]*(i%2?1:-1)>0)
    near([distance(a,b),distance(b,c)],[1,.75])
    for(const [j,len,child] of [[root,1,b],[root-1,.75,c]]){
      const p=xyz(pose,j)
      near(p.map((x,k)=>x-len*pose[j*12+k*4+1]),child)
    }
  }
  for(const j of [3,4,5,6,10,11,12,13,26,27]){
    const hand=(j<=6||j===26)?7:14
    near([distance(xyz(pose,j),xyz(pose,hand))],[distance(xyz(input,j),xyz(input,hand))])
    assert.notDeepEqual(xyz(pose,j),xyz(input,j))
  }
  assert.deepEqual(pose.slice(204,216),Array.from(input.slice(204,216)))
  blendRigidPose(pose,input,.5)
})

test('outer and inner limits, opposite axis, equal-length fold and collinear hint',()=>{
  for(const [target,expected] of [[[0,5,0],[0,1.75,0]],[[.1,0,0],[.25,0,0]],
    [[0,0,0],[0,-.25,0]],[[0,-1,0],[0,-1,0]]]){
    const pose=solve({chain:'leg.R',target,pole:[0,0,0]})
    near(xyz(pose,19),expected)
    near([distance(xyz(pose,20),xyz(pose,19))],[.75])
    blendRigidPose(pose,pose,.5)
  }
  const folded=solve({chain:'arm.R',target:[0,0,0]},straight(1))
  near(xyz(folded,7),[0,0,0])
  near([distance(xyz(folded,8),[0,0,0])],[1])
  near(xyz(solve({chain:'arm.R',target:[1,-1,0],weight:.5}),7),[.5,-1.375,0])
})

test('continuous orbit through ±180° and a singular pole has bounded angle steps',()=>{
  const bytes=bakeMotion({...motion,count:361,constraints:i=>{
    const angle=i*Math.PI/180
    return [{chain:'leg.L',target:[0,-Math.cos(angle),Math.sin(angle)],
      pole:[i===180?0:1,0,0]}]
  }}).bytes
  let last=row(bytes)
  for(let i=1;i<=360;i++){
    const pose=row(bytes,i)
    for(const j of [24,23]){
      const v=xyz(pose,j-1).map((x,k)=>x-xyz(pose,j)[k])
      const w=xyz(last,j-1).map((x,k)=>x-xyz(last,j)[k])
      assert(distance(v,w)<.018)
      for(const k of [0,1,2]){
        const column=m=>[0,4,8].map(offset=>m[j*12+offset+k])
        assert(distance(column(pose),column(last))<.05)
      }
    }
    last=pose
  }
})

test('near-collinear crossing does not invert the elbow, a constraint break resets its side',()=>{
  for(const pole of [undefined,[0,-3,0]]){
    const {bytes}=bakeMotion({...motion,count:7,constraints:i=>[{
      chain:'arm.R',target:[(i-2)*.001,-1,0],pole,weight:i===5?0:1
    }]})
    const elbow=i=>xyz(row(bytes,i),8)
    for(let i=1;i<5;i++)assert(distance(elbow(i-1),elbow(i))<.002)
    assert(elbow(0)[0]>0&&elbow(6)[0]<0)
  }
})

test('zero, duplicate and invalid inputs are handled before packaging',()=>{
  const valid={chain:'arm.R',target:[0,0,.1]}
  const pose=straight(),blank=pose.slice()
  blank.fill(0,9*12,10*12)
  const unchanged=solve({chain:'arm.R',weight:0},blank)
  assert.deepEqual(unchanged,Array.from(blank))
  assert.throws(()=>solve(valid,blank),/rigid/)
  const collapsed=pose.slice()
  collapsed[8*12+7]=0
  assert.throws(()=>solve(valid,collapsed),/bone/)
  for(const rule of [{chain:'unknown'},{target:[1,0]},{pole:[0,1,Infinity]},{weight:-1},{weight:1.1}])
    assert.throws(()=>solve({...valid,...rule}))
  assert.throws(()=>bakeMotion({...motion,constraints:()=>[valid,valid]}),/Duplicate/)
  for(const p of [pose.subarray(0,300),pose.fill(NaN)])assert.throws(()=>solve(valid,p))
})

test('native Gym tracks round-trip untouched, including the reserved slot and source times',async()=>{
  const {files,meta}=gymAssets()
  const tracks=gymTracks(meta,id=>files[id])
  const outputs=[]
  for(const {id,frames:count,fps,sha256} of meta.tracks.slice(1)){
    const poseKey=await tracks.select(meta.tracks.find(t=>t.id===id))
    const result=bakeMotion({id,count,fps,poseKey,constraints:(row,ms)=>{
      assert.equal(ms,row*1000/fps)
      return [{chain:'leg.R',weight:0}]
    }})
    assert.equal(digest(result.bytes),sha256)
    outputs.push(result)
  }
  assert(packMotions(outputs).bytes.equals(files.motion))
  await tracks.dispose()
})

test('solving all four stock tracks at their original endpoints preserves the angular branch',async()=>{
  const {files,meta}=gymAssets()
  const tracks=gymTracks(meta,id=>files[id])
  const limbs=[['arm.R',7],['arm.L',14],['leg.R',19],['leg.L',22]]
  for(const t of meta.tracks){
    const poseKey=await tracks.select(t)
    const {bytes}=bakeMotion({id:t.id,fps:t.fps,count:t.frames,poseKey,
      constraints:i=>limbs.map(([chain,slot])=>({chain,target:xyz(poseKey(i),slot)}))})
    let max=0
    for(let i=0;i<t.frames;i++){
      const original=poseKey(i)
      for(let j=0;j<336;j++)
        max=Math.max(max,Math.abs(original[j]-bytes.readFloatLE(1344*i+4*j)))
    }
    assert(max<1e-7,t.id+' max error '+max)
  }
  await tracks.dispose()
})

test('Hello compact → Misa ABI → packMotions → CPU, zero weight matches all 150 source frames',async()=>{
  const {source,baked}=wave()
  const raw=bakeMotion(source)
  const zero=bakeMotion({...source,constraints:()=>[{chain:'arm.R',weight:0}]})
  assert(raw.bytes.equals(zero.bytes))
  const {bytes,records}=packMotions([baked])
  const {instance}=await WebAssembly.instantiate(bytes)
  const decoded=new Float32Array(instance.exports.memory.buffer,records[0].offset,source.count*336)
  assert.equal(digest(Buffer.from(decoded.buffer,0,decoded.byteLength)),records[0].sha256)
  const camera=new SceneCamera()
  const model=packCharacter('original',groups)
  assert.equal(model.descriptor.abi,characterABI)
  assert.deepEqual(model.descriptor.slots,[...misaSlots].sort((a,b)=>a-b))
  const actor=await loadCharacter(model.descriptor,model.bytes)
  const view=camera.view()
  function pixels(pose){
    const {buffer,byteOffset,byteLength}=actor.frame(pose,view)
    return Buffer.from(buffer,byteOffset,byteLength)
  }
  let changed=0
  for(let i=0;i<source.count;i++){
    const compact=source.poseKey(i)
    const base=Array.from({length:28},()=>transform())
    for(const [j,slot] of misaSlots.entries())base[slot]=compact.slice(12*j,12*j+12)
    const reference=Buffer.from(pixels(base.flat()))
    const key=decoded.subarray(i*336,(i+1)*336)
    assert(reference.equals(pixels(row(zero.bytes,i))))
    const same=reference.equals(pixels(key))
    if(!same)changed++
    if(i<=22||i>=52)assert(same)
    if(i===37){
      near(xyz(key,7),[-.55,1.54,.12])
      assert(!same)
    }
    for(const [j,k] of [[9,8],[8,7],[7,26],[7,3],[7,4],[7,5],[7,6]]){
      near([distance(xyz(key,j),xyz(key,k))],[distance(xyz(base[j],0),xyz(base[k],0))])
    }
  }
  assert(changed>=25)
  assert.deepEqual(baked.markers.events.map(e=>e.row),[37,67])
  actor.dispose()
  camera.dispose()
})
