// The source palette has 28 slots. Only 27 carry geometry. In the compact
// Misa 360 skeleton slot 17 becomes Thumb.R and slot 26 becomes Thumb.L.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {product,transform} from '../../../lib/matrix.js'
import {pose} from '../misa-360/pose.mjs'
import {packModel,tracks} from '../misa-360/model.mjs'

export const slotToJoint=Object.freeze([
  0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,null,18,19,20,21,22,23,24,25,17,26
])
const json=readFileSync(new URL('./remake1000.json',import.meta.url))
assert.equal(createHash('sha256').update(json).digest('hex'),
  '4514873f31a98d7587ab199b49eb28778fa77c5644b958c86f3ceabca68c8ae1','Expected the eye-v3 mesh')
export const groups=JSON.parse(json)
export const vertices=[],idx=[]
for(const [slot,tone,values,indices] of groups){
  const bone=slotToJoint[slot]
  assert(Number.isInteger(bone)&&Number.isInteger(tone)&&tone>0&&tone<=255)
  assert(values.length%6===0&&values.every(Number.isSafeInteger)&&indices.length%3===0)
  const base=vertices.length
  for(let k=0;k<values.length;k+=6){
    const [x,nx,y,ny,z,nz]=values.slice(k,k+6)
    const p=[x/16000,y/16000,z/16000,nx/16384,ny/16384,nz/16384]
    vertices.push({p,bone,tone})
  }
  for(const i of indices){
    assert(Number.isInteger(i)&&i>=0&&i<values.length/6)
    idx.push(base+i)
  }
}
assert.deepEqual([groups.length,vertices.length,idx.length],[86,869,3000])
export const model=()=>packModel(vertices,idx)

// Fit the public animations to the eye sockets and wider palms of this mesh.
// Keep the animated eye bases (including blink scale) and move the pivots
// relative to the head, never relative to the camera.
function retarget(data,frame){
  const m=pose(data,frame)
  const joint=j=>m.slice(j*12,j*12+12)
  for(let side=0;side<2;side++){
    const sign=side?-1:1,hand=7+side*7,palm=joint(hand)
    const socket=product(joint(2),transform(-.162*sign,-.115,.302))
    for(const k of [3,7,11])m[side*12+k]=socket[k]

    // Keep each finger's signed spread. The longer single-segment fingers
    // need less flexion than the 360 model to keep the ring clear of the palm.
    let grip=0
    for(let f=0;f<4;f++){
      const j=hand-4+f,digit=joint(j),depth=1.5-f
      const local=(r,c)=>palm[r]*digit[c]+palm[r+4]*digit[c+4]+palm[r+8]*digit[c+8]
      const flex=.53*Math.atan2(local(1,0),local(0,0))
      const spread=Math.atan2(local(2,1),local(2,2))
      grip+=Math.abs(flex)/4
      const finger=transform(.009*sign,-.103+Math.abs(depth)*.006,depth*.034,spread,0,flex)
      m.splice(j*12,12,...product(palm,finger))
    }
    const thumb=transform(.026*sign,-.039,.046,-.8+.10*grip,0,sign*(.53+.33*grip))
    m.splice((side?26:17)*12,12,...product(palm,thumb))
  }
  return m
}
export const clips=()=>tracks(retarget)
