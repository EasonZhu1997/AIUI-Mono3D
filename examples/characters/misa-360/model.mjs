import {readFileSync} from 'node:fs'
import {geometry} from './geometry.mjs'
import {pose} from './pose.mjs'
import {motions} from '../misa-4062/render.mjs'
import assert from 'node:assert/strict'

export const count=motions.reduce((s,[,n])=>s+n,0)
export const groups=geometry().sort((a,b)=>a.bone-b.bone)
export const vertices=groups.flatMap(g=>g.points.map(p=>({p,bone:g.bone,tone:g.tone})))
export const idx=[]
let start=0
for(const g of groups){
  for(const i of g.indices){assert(i>=0&&i<g.points.length);idx.push(start+i)}
  start+=g.points.length
}
assert.equal(idx.length,3000)
export function model(){
  return packModel(vertices,idx)
}
export function packModel(vertices,idx){
  const n=vertices.length,first=16+28*n,rest=(first+2*idx.length+3)&~3
  const bytes=Buffer.alloc(rest+26*48)
  ;[n,idx.length/3,first,rest].forEach((x,i)=>bytes.writeUInt32LE(x,i*4))
  vertices.forEach(({p,bone,tone},i)=>{
    const base=16+28*i
    p.forEach((x,k)=>bytes.writeFloatLE(x,base+4*k))
    bytes.writeUInt16LE(bone,base+24)
    bytes.writeUInt16LE(tone,base+26)
  })
  idx.forEach((x,i)=>bytes.writeUInt16LE(x,first+2*i))
  return bytes
}
export function tracks(sample=pose){
  const data=readFileSync(new URL('../misa-4062/poses.bin',import.meta.url)).subarray(3551*28+4062*6)
  assert.equal(data.length,628*count)
  const block=Buffer.alloc(648*count)
  for(let i=0;i<count;i++){
    const m=sample(data,i)
    assert.equal(m.length,27*12)
    for(let j=0;j<m.length;j++){
      assert(Number.isFinite(m[j]))
      block.writeInt16LE(Math.round(m[j]*(j%4===3?10000:30000)),648*i+2*j)
    }
  }
  return block
}
