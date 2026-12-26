// Compare full image/depth planes to the unmodified reference, not a second
// invocation of the candidate. MONO3D_ALL=1 exercises the complete orbit grid.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {model,tracks} from '../examples/characters/misa-360/model.mjs'
const sha=b=>createHash('sha256').update(b).digest('hex')
const bytes=file=>readFileSync(new URL('../examples/characters/misa-360/'+file+'.wasm',import.meta.url))
const create=file=>new WebAssembly.Instance(new WebAssembly.Module(bytes(file))).exports
const full=process.env.MONO3D_ALL==='1'
test('P40 retains stock mesh, tracks, fixed memory and render ABI',()=>{
  assert.equal(sha(bytes('misa360')),'4ed800d9f1575325c1c1474bc2ca0b435a0d7d8d0f3737ffa6c72ab347cd0797')
  const a=create('misa360'),b=create('speed')
  assert.deepEqual(Object.keys(b).sort(),Object.keys(a).sort())
  assert.equal(b.memory.buffer.byteLength,a.memory.buffer.byteLength)
  assert.throws(()=>b.memory.grow(1))
  for(const [offset,data] of [[8192,model()],[1664000,tracks()]])
    for(const w of [a,b])assert(Buffer.from(w.memory.buffer,offset,data.length).equals(data))
  b.init()
  for(const [k,w,h] of [[-1,480,352],[1350,1,1],[2,481,352],[2,1,353],[0,0,1],[0,1,-1]])
    assert.throws(()=>b.render(k,1,0,1,0,1,w,h), WebAssembly.RuntimeError)
  new Uint32Array(b.memory.buffer,8192,1)[0]=930
  assert.throws(()=>b.init(), WebAssembly.RuntimeError)
})
test('P40 and stock agree byte for byte on RGBA and depth through rotation, clipping and odd spans',()=>{
  const a=create('misa360'),b=create('speed')
  a.init();b.init()
  let count=0
  const hashSet=new Set()
  function check(k,yaw,pitch,zoom,w=480,h=352){
    const args=[k,Math.cos(yaw),Math.sin(yaw),Math.cos(pitch),Math.sin(pitch),zoom,w,h]
    const p=a.render(...args)
    assert.equal(b.render(...args),p)
    for(const offset of [p,280000]){
      const old=Buffer.from(a.memory.buffer,offset,w*h*4)
      const now=Buffer.from(b.memory.buffer,offset,w*h*4)
      if(!old.equals(now))assert.fail('Mismatch at '+JSON.stringify({offset,args}))
    }
    count++
    return Buffer.from(b.memory.buffer,p,w*h*4)
  }
  const views=Array.from({length:8},(_,i)=>[45*i,0]).concat([[0,90],[0,-90],[30,35],[210,-35],[30,-35],[210,35],[120,-50],[300,50]])
  for(const [x,y] of views)for(let k=0;k<1350;k+=full?1:37)
    check(k,x*Math.PI/180,y*Math.PI/180,1.025)
  for(let i=0;i<150;i++)hashSet.add(sha(check(900+i,Math.PI/2,0,1.025)))
  assert.equal(hashSet.size,150)
  for(let i=0;i<(full?1024:96);i++){
    const [w,h]=[[1,1],[7,23],[120,90],[479,351],[480,1],[1,352],[480,352],[277,139]][i%8]
    check((i*71)%1350,i*.271,Math.sin(i*.31)*Math.PI/2,[.02,.5,.95,1.025,2.2,4][Math.floor(i/8)%6],w,h)
  }
  console.log({count,views:views.length,distinctSideJog:hashSet.size,rgbaMismatch:0,depthMismatch:0})
})
test('P40 shares only upload storage and recovers on context-local hosts',()=>{
  const actor=new Misa360(create('speed')).configure({sharedUpload:true})
  let allocations=0
  function target(strict=false){
    return {
      createImageData(w,h){allocations++;return {owner:this,data:new Uint8ClampedArray(w*h*4)}},
      putImageData(image){if(strict&&image.owner!==this)throw Error('foreign');this.hash=sha(image.data)}
    }
  }
  const a=target(),b=target(),c=target(true)
  actor.paint(a,6,0)
  const saved=a.hash
  actor.paint(b,6,1/60)
  assert.notEqual(saved,b.hash)
  actor.paint(a,6,0)
  assert.equal(a.hash,saved)
  assert.equal(allocations,1)
  actor.paint(c,6,0)
  assert.equal(c.hash,saved)
  assert.equal(allocations,2)
  assert.equal(actor.sharedUpload,false)
  actor.configure({reuse:true,sharedUpload:true})
  assert(actor.paint(c,6,0));assert(!actor.paint(c,6,0))
  assert(actor.paint(b,6,0))
  assert(actor.paint(b,6,0,1e-5))
  actor.invalidate();assert(actor.paint(b,6,0,1e-5))
  actor.resize(1,1);assert(actor.paint(b,6,0));assert.equal(actor.pic.data.length,4)
  actor.resize(480,352);actor.paint(b,6,0);assert.equal(b.hash,saved)
})
