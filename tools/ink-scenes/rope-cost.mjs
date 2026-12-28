// Diagnostic microbenchmarks. Isolate the cost of a single component
// over the complete public track. Do not sum overlapping measurements.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {gymAssets} from '../../examples/characters/misa-gym/source.mjs'
import {studioLines} from '../../examples/characters/misa-gym/studio.js'

const [first]=process.argv.slice(2)
if(!first||!process.threadCpuUsage)throw Error('node tools/ink-scenes/rope-cost.mjs FIRST_SNAPSHOT')
const {files,meta}=gymAssets()
const get=f=>new WebAssembly.Instance(new WebAssembly.Module(files[f])).exports
const actor=get('original'),motion=get('motion')
const lines=studioLines(),track=meta.tracks.find(t=>t.id==='rope')
const size=480*352,rgba=new Uint32Array(actor.memory.buffer,960000,size),depth=new Uint32Array(actor.memory.buffer,280000,size)
const f=(at,len)=>new Float32Array(actor.memory.buffer,at,len)
actor.init()
f(269336,lines.length).set(lines)
f(5400,12).set([1,0,0,0,0,1,0,0,0,0,1,0])
const pose=f(6000,336)
assert.equal(track.frames,30)
const rows=Array.from({length:track.frames},(_,i)=>new Float32Array(motion.memory.buffer,track.offset+i*1344,336))
function draw(i){pose.set(rows[i]);actor.render(1,0,lines.length/7,i*2*Math.PI/30)}
const frames=rows.map((v,i)=>{draw(i);return {rgba:rgba.slice(),depth:depth.slice()}})
const base=frames[1],cap=16*1024*1024
// These are trusted copies of the same project. Keep internal probes
// entirely out of the example and time the actual packing implementations.
const path='examples/characters/misa-gym/rope-cache.js'
const extract=(src,names)=>Function('"use strict";\n'+src.replace('export function ropeCycle','function ropeCycle')+'\nreturn {'+names+'}')()
const js=extract(readFileSync(resolve(first,path),'utf8'),'difference,restore')
const text=readFileSync(new URL('../../'+path,import.meta.url),'utf8')
const saved=extract(text,'restore,makeSpanBase')
rgba.set(base.rgba);depth.set(base.depth)
const live=saved.makeSpanBase(rgba,depth,cap)
const bytes=Uint8Array.from(JSON.parse(text.match(/WebAssembly\.Module\(Uint8Array\.from\((\[[\d,]+\])\)/)[1]))
const {memory,scan}=new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
const buf=new Uint32Array(memory.buffer),output=new Uint32Array(memory.buffer,size*16)
buf.set(base.rgba);buf.set(base.depth,size)
function copy(i){buf.set(frames[i].rgba,size*2);buf.set(frames[i].depth,size*3)}
const pack=i=>{copy(i);return scan()}
const old=frames.map(x=>js.difference(base,x.rgba,x.depth,cap))
const lengths=frames.map((v,i)=>pack(i))
const next=frames.map(v=>{
  rgba.set(v.rgba);depth.set(v.depth)
  return live.pack(cap)
})
for(const [i,encoded] of next.entries()){
  saved.restore(base,encoded,rgba,depth)
  assert.deepEqual(rgba,frames[i].rgba)
  assert.deepEqual(depth,frames[i].depth)
}
const stages={
  draw,
  scalarDiffAndAllocate:i=>js.difference(base,frames[i].rgba,frames[i].depth,cap).bytes,
  scalarRestore:i=>js.restore(base,old[i],rgba,depth),
  stagingCopy:copy,
  compareAndPack:()=>scan(),
  stagingAndPack:pack,
  allocatePacked:i=>output.slice(0,lengths[i]).length,
  stagingPackAndAllocate:()=>live.pack(cap).bytes,
  restore:i=>saved.restore(base,next[i],rgba,depth)
}
const groups=Object.entries(stages),samples=Object.fromEntries(groups.map(([k])=>[k,[]]))
let total=0
for(let round=-2;round<6;round++){
  for(const [key,run] of round%2?groups.toReversed():groups){
    let cpu=0
    for(let j=0;j<4;j++)for(let i=0;i<rows.length;i++){
      // A scan-only pass still sees all poses. The input copy is excluded.
      if(key==='compareAndPack')copy(i)
      if(key==='stagingPackAndAllocate'){rgba.set(frames[i].rgba);depth.set(frames[i].depth)}
      const start=process.threadCpuUsage()
      total+=run(i)||0
      const {user,system}=process.threadCpuUsage(start)
      cpu+=user+system
    }
    if(round>=0)samples[key].push(cpu/(4*rows.length))
  }
}
console.log(JSON.stringify({unit:'microseconds/frame',poses:rows.length,rounds:6,samples,total,
  packedBytes:lengths.reduce((a,b)=>a+4*b,0),views:next.reduce((n,row)=>n+row.runs.length/3*2,0),
  stagingBytes:memory.buffer.byteLength}))
