// Build-time only. Split the last, known active data segment, never code.
// A changed layout must be reviewed against compile.mjs / Tai Chi build.mjs.
import assert from 'node:assert/strict'
import {leb,segment} from '../../examples/characters/misa-360/compile.mjs'
import {motions360} from '../../examples/characters/misa-360/misa.js'
import {formStarts,taichiSeconds,taichiFPS} from '../../examples/characters/misa-taichi/actor.js'

const address=1664000,header=28*4
function replaceTrack(module,track,first){
  const tail=segment(address,track)
  assert(module.subarray(-tail.length).equals(tail),'motion segment does not match the known layout')
  let cursor=8
  while(cursor<module.length){
    const id=module[cursor++],sizeAt=cursor
    let count=0,shift=0
    do{
      if(cursor>=module.length||shift>28)throw Error('Invalid section length')
      count+=(module[cursor]&127)*2**shift
      shift+=7
    }while(module[cursor++]&128)
    assert(leb(count).equals(module.subarray(sizeAt,cursor)))
    if(id===11){
      assert.equal(cursor+count,module.length,'expected final data section')
      assert(count>tail.length)
      const data=Buffer.concat([module.subarray(cursor,module.length-tail.length),segment(address,first)])
      const core=Buffer.concat([module.subarray(0,sizeAt),leb(data.length),data])
      assert(WebAssembly.validate(core))
      return core
    }
    cursor+=count
  }
  throw Error('Missing motion section')
}

// Original keys are delta-coded independently for 27 joints. Every form
// boundary has an exact key. Re-anchor the first key, retaining the end key
// for interpolation. All other deltas stay byte-for-byte unchanged.
function splitForms(wasm){
  const mem=wasm.memory.buffer
  const offsets=new Uint32Array(mem,address,28).slice()
  assert.equal(offsets[0],header)
  const track=Buffer.from(new Uint8Array(mem,address,offsets[27]))
  wasm.init()
  const absolute=Buffer.from(mem,address,track.length)
  const next=offsets.slice(0,27)
  const clips=formStarts.map((time,i)=>{
    const start=time*taichiFPS,end=(formStarts[i+1]??taichiSeconds)*taichiFPS
    const index=Buffer.alloc(header),parts=[index]
    let cursor=header
    for(let j=0;j<27;j++){
      const first=next[j],limit=offsets[j+1]
      assert.equal(absolute.readUInt16LE(first),start)
      let at=first
      while(at+16<limit&&absolute.readUInt16LE(at)<end)at+=16
      assert.equal(absolute.readUInt16LE(at),end)
      assert(at>first&&at+16<=limit)
      next[j]=at
      index.writeUInt32LE(cursor,4*j)
      parts.push(absolute.subarray(first,first+16),track.subarray(first+16,at+16))
      cursor+=at+16-first
    }
    index.writeUInt32LE(cursor,27*4)
    return {id:'q'+String(i+1).padStart(2,'0'),start,frames:end-start,data:Buffer.concat(parts)}
  })
  for(let j=0;j<27;j++)assert.equal(next[j]+16,offsets[j+1])
  return {track,clips}
}

function splitCompact(wasm,kind){
  const track=Buffer.from(wasm.memory.buffer,address,1350*648)
  const clips=motions360.map((name,i)=>{
    const start=i*150,frames=i===7?300:150
    assert.equal(wasm.pose(start),address+start*648)
    assert.equal(wasm.pose(start+frames-1),address+(start+frames-1)*648)
    return {id:kind+'-'+name,start,frames,data:track.subarray(start*648,(start+frames)*648)}
  })
  return {track,clips}
}

export function splitKernel(module,kind){
  assert(['360','eye','taichi'].includes(kind))
  const wasm=new WebAssembly.Instance(new WebAssembly.Module(module)).exports
  const {track,clips}=kind==='taichi'?splitForms(wasm):splitCompact(wasm,kind)
  const [initial,...optional]=clips
  const core=replaceTrack(module,track,initial.data)
  // Memory capacity stays fixed. No optional key data belongs in the core.
  const test=new WebAssembly.Instance(new WebAssembly.Module(core)).exports
  assert.equal(test.memory.buffer.byteLength,wasm.memory.buffer.byteLength)
  const area=Buffer.from(test.memory.buffer,address,track.length)
  assert(area.subarray(0,initial.data.length).equals(initial.data))
  assert(!area.subarray(initial.data.length).some(Boolean))
  return {core,initial,optional}
}
