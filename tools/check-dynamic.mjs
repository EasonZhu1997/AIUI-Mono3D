import {readFileSync as read} from 'node:fs'
import {misa} from '../examples/characters/misa-4062/render.mjs'
import assert from 'node:assert/strict'
const stock=await misa()
const dir='examples/dynamic/'
const mem=new WebAssembly.Memory({initial:42,maximum:42})
const live=(await WebAssembly.instantiate(read(dir+'live.wasm'),{env:{memory:mem}})).instance.exports
new Uint8Array(mem.buffer,4096,971600).set(read('examples/characters/misa-4062/poses.bin'))
live.begin()
const lookup=new Uint32Array(stock.palette.buffer)
let total=0
for(const c of stock.clips){
  const count=c.width*c.height
  const mono=new Uint8Array(mem.buffer,1940000,count+4*c.height),rgba=new Uint32Array(mem.buffer,2000000,count)
  let bytes=0
  for(let i=0;i<c.count;i++){
    const expected=c.draw(i)
    const len=live.render(total,c.x,c.y,c.width,c.height)
    const saved=Buffer.from(mono.subarray(0,len))
    const plane=Buffer.alloc(count)
    for(let off=0;off<len;){
      const pos=saved.readUInt16LE(off),n=saved.readUInt16LE(off+2)
      off+=4
      saved.copy(plane,pos,off,off+n)
      off+=n
    }
    assert.equal(Buffer.compare(expected,plane),0,'indexed pose '+total)
    assert.ok(len<=mono.length)
    live.expand(len,count)
    bytes+=len
    for(let j=0;j<count;j++)if(rgba[j]!==lookup[expected[j]])throw Error('colour mismatch '+total)
    total++
  }
  console.log(c.id,bytes)
}
console.log('Checked '+total+' native poses, indexed pixels and full RGBA')
