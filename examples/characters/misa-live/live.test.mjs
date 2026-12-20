import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {Misa} from './misa.js'
import {transform} from '../../../lib/matrix.js'

const binary=readFileSync(new URL('misa.wasm', import.meta.url))
const module=new WebAssembly.Module(binary)
function make(){
 const wasm=new WebAssembly.Instance(module,{}).exports
 const ctx={
  createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
  fillRect(){},
  putImageData(pic,x,y){
   const p=pic.data
   assert.ok(p.some((v,i)=>i%4===1&&v>120))
   this.result=createHash('sha256').update(p).update(x+','+y).digest('hex')
  }
 }
 const actor=new Misa(wasm,ctx)
 const frame=(index,t,camera=transform())=>{actor.paint(ctx,index,t,camera);return ctx.result}
 return {actor,wasm,frame}
}
test('fixed mesh and fixed memory, every action deforms geometry',()=>{
 const {actor,wasm,frame}=make()
 const initial=wasm.memory.buffer
 const mesh=new DataView(initial,8192)
 assert.equal(mesh.getUint32(0,true),1794)
 assert.equal(mesh.getUint32(4,true),1813)
 assert.equal(initial.byteLength,26*65536)
 for(let i=0;i<3;i++){
  const images=new Set(Array.from({length:40},(_,k)=>frame(i,k*.025)))
  assert.ok(images.size>30)
 }
 assert.equal(actor.frame,120)
 assert.equal(wasm.memory.buffer,initial)
})
test('a 3DoF turn changes the same pose, recentering reproduces it',()=>{
 const {frame}=make()
 const neutral=frame(1,.57)
 assert.notEqual(frame(1,.57,transform(0,0,0,0,.12)),neutral)
 assert.notEqual(frame(1,.57,transform(0,0,0,.08,0,-.06)),neutral)
 assert.equal(frame(1,.57),neutral)
})
test('invalid render bounds and corrupt data fail before drawing',()=>{
 const {wasm}=make()
 assert.throws(()=>wasm.draw(481,352),WebAssembly.RuntimeError)
 assert.throws(()=>wasm.draw(480,353),WebAssembly.RuntimeError)
 const mesh=new DataView(wasm.memory.buffer,8192)
 mesh.setUint16(mesh.getUint32(8,true),65535,true)
 assert.throws(()=>wasm.init(),WebAssembly.RuntimeError)
})
