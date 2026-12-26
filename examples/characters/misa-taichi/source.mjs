// Only geometry and timed world transforms from the owner-supplied Songfeng V3 set.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {packModel} from '../misa-360/model.mjs'
export const read=f=>readFileSync(new URL(f,import.meta.url))
export const sha=b=>createHash('sha256').update(b).digest('hex')
const source=read('Misa-Songfeng.json')
assert.equal(sha(source),'05b4e90bd95aa69fccefe878dff041371b8ec94b124c98d58118125fa5c4e538')
// Slot 17 is unused. Preserve both independent thumbs, as in eye-v3.
export const slots=Array.from({length:27},(_,i)=>i===17?26:i===26?27:i)
export const vertices=[],idx=[],groups=JSON.parse(source)
for(const [slot,tone,values,indices] of groups){
  const bone=slots.indexOf(slot),base=vertices.length
  assert(bone>=0&&tone>0&&tone<=255&&values.length%6===0&&indices.length%3===0)
  for(let i=0;i<values.length;i+=6){
    const [x,u,y,v,z,w]=values.slice(i,i+6)
    vertices.push({p:[x/16000,y/16000,z/16000,u/16384,v/16384,w/16384],bone,tone})
  }
  for(const i of indices){
    assert(Number.isInteger(i)&&i>=0&&i<values.length/6)
    idx.push(base+i)
  }
}
assert.deepEqual([groups.length,vertices.length,idx.length],[80,857,3000])
export const mesh=packModel(vertices,idx)
export const clips=JSON.parse(read('tracks.json'))
export const stride=28*12, fps=30, count=9450
export function motion(){
  const frames=new Float32Array((count+1)*stride)
  let cursor=0
  for(const [i,c] of clips.entries()){
    const src=read(c.file)
    assert.equal(sha(src),c.sha256)
    assert.equal(c.id,'q'+String(i+1).padStart(2,'0'))
    assert.equal(c.fps,fps)
    assert.equal(c.start*fps,cursor)
    assert.equal(c.duration*fps+1,c.frames)
    assert.equal(src.length,c.frames*stride*4)
    const data=new Float32Array(src.buffer,src.byteOffset,src.length/4)
    assert(data.every(Number.isFinite))
    if(i)assert.deepEqual(data.subarray(0,stride),frames.subarray(cursor*stride,(cursor+1)*stride))
    frames.set(data,cursor*stride)
    cursor+=c.frames-1
  }
  assert.deepEqual([clips.length,cursor],[24,count])
  assert.deepEqual(frames.slice(-stride),frames.slice(0,stride))
  return frames
}
export function row(frames,i,j){
  const k=i*stride+slots[j]*12
  return frames.subarray(k,k+12)
}
