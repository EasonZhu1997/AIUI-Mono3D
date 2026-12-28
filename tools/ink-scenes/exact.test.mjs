import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {makeCube} from '../../examples/cube.js'
import {openCube} from '../../examples/cube-lab/scene.js'
import {createOrbit} from '../../examples/orbit.js'
import {ropeCycle} from '../../examples/characters/misa-gym/rope-cache.js'
import {loadMono3D,pixelBytes,workBytes} from '../../lib/mono3d.js'
import {Clock,plane} from '../playback-fixtures.mjs'

const kernel=readFileSync(new URL('../../assets/mono3d.wasm',import.meta.url))
const width=480,height=352,words=width*height
const equal=(a,b)=>Buffer.from(a.buffer,a.byteOffset,a.byteLength).equals(
  Buffer.from(b.buffer,b.byteOffset,b.byteLength))

test('all 1021 sample sums, alpha, lane order, poison, edges and lit count at 4-byte alignment',async()=>{
  const memory=new WebAssembly.Memory({initial:68,maximum:69})
  const offset=65540,out=offset+workBytes(2)
  const r=await loadMono3D(kernel,memory,offset,out)
  const reference=new Uint32Array(words)
  for(let k=0;k<6;k++){
    memory.grow(k===3?1:0)
    const work=new Uint8Array(memory.buffer,offset,workBytes(2))
    work.fill(255)
    r.begin(2)
    assert(!work.some(Boolean))
    r.pixels.fill(121)
    const plane=work.subarray(4*pixelBytes)
    const depth=new Uint32Array(memory.buffer,offset,pixelBytes)
    depth.fill(0x7f800003)
    let lit=0
    for(let i=0;i<words;i++){
      // Wide runs trigger the uniform fast case. The other passes mix
      // four unrelated sums, including one black, opaque sample.
      let n=k===0?0:k===1?Math.floor(i/4)%1021:k===2?1020:(i*79+k)%1021
      if(k===5)n=i===0||i===words-1?1:0
      const g=(n+2)>>2
      reference[i]=n===0?0:0xff000000|Math.round(64*g/255)|g<<8|Math.round(94*g/255)<<16
      if(n)lit++
      const p=1920*Math.floor(i/480)+2*(i%480)
      for(let j=0;j<4;j++){
        const lane=(j+i+k)%4,t=Math.min(n,255)
        plane[p+(lane&1)+(lane>>1)*960]=t
        n-=t
      }
    }
    const prior=work.slice()
    assert.equal(r.finish(),lit)
    assert(equal(r.pixels,reference))
    assert(equal(work,prior))
    plane.fill(0)
    r.pixels.fill(255)
    assert.equal(r.finish(),0)
    assert(!r.pixels.some(Boolean))
  }
})

test('the held Cube and orbit survive detached buffers and overwritten scratch and output planes',async()=>{
  const instantiate=WebAssembly.instantiate,host=new Clock(),ctx=plane()
  let memory
  WebAssembly.instantiate=async(...args)=>{
    memory=args[1].env.memory
    return instantiate(...args)
  }
  try{
    for(const scale of [1,2]){
      const player=await openCube(ctx,kernel,{host,scale,surface:{exclusive:true,retained:true}})
      try{
        player.show()
        host.wake()
        player.setPaused(true)
        const current=ctx.bytes.slice()
        player.hide()
        memory.grow(0)
        new Uint8Array(memory.buffer,65536).fill(195)
        ctx.bytes.fill(94)
        player.show()
        assert(equal(current,ctx.bytes))
        ctx.bytes.fill(17)
        new Uint8Array(memory.buffer,65536).fill(13)
        player.invalidate()
        assert(equal(current,ctx.bytes))
        player.setPaused(false)
        if(host.timer)host.wake()
        assert.equal(player.stats().errors,0)
      }finally{player.dispose()}
      const draw=await makeCube(kernel,scale)
      const truth=draw(1.23).slice()
      memory.grow(0)
      assert(equal(draw(1.23),truth))
    }
    const orbit=await createOrbit(kernel)
    orbit.draw(2.3)
    const truth=orbit.pixels.slice()
    memory.grow(0)
    new Uint8Array(memory.buffer,131072).fill(125)
    orbit.draw(2.3)
    assert(equal(orbit.pixels,truth))
  }finally{WebAssembly.instantiate=instantiate}
})

for(const [limit,legacy] of [[3,false],[16,true],[16,false]])test(
  'signed zero, NaN and depth-only writes at '+limit+' MiB, legacy='+legacy,t=>{
  if(legacy)t.mock.method(WebAssembly,'Module',()=>{throw Error('No synchronous Wasm module')})
  const memory=new WebAssembly.Memory({initial:25,maximum:25})
  const pixels=new Uint8ClampedArray(memory.buffer,960000,pixelBytes)
  const rgba=new Uint32Array(memory.buffer,960000,words)
  const depth=new Uint32Array(memory.buffer,280000,words)
  const cycle=ropeCycle(limit*1024*1024)
  const actor={descriptor:{abi:1}},view={yaw:0,matrix:new Array(12).fill(0)},pose=new Float32Array(336)
  const save=i=>{
    assert(!cycle.get(actor,view,i,i,pose))
    cycle.save(actor,view,i,i,pose,pixels)
  }
  save(0)
  save(0)
  for(const i of [0,3,4,479,480,482,483,484,words-1])depth[i]=i%2?0x80000000:0x7fc04321
  save(1)
  const exact=depth.slice()
  depth.fill(42)
  rgba.fill(43)
  assert.equal(cycle.get(actor,view,1,1,pose),pixels)
  assert(equal(depth,exact)&&!rgba.some(Boolean))
  const metrics=cycle.stats()
  assert.equal(metrics.scanner,limit===16&&!legacy?'i64':'scalar')
  assert(metrics.bytes<=metrics.limit)
  assert(!cycle.get(actor,view,1,1.000000000000001,pose))
  pose[335]=-0
  assert(!cycle.get(actor,view,1,1,pose))
  pose[335]=0
  if(limit===16){
    rgba.fill(0x80000000);depth.fill(0x7ff12345)
    save(2)
    rgba.fill(3);depth.fill(4)
    assert.equal(cycle.get(actor,view,2,2,pose),pixels)
    assert(rgba.every(x=>x===0x80000000)&&depth.every(x=>x===0x7ff12345))
  }
  memory.grow(0)
  assert(!cycle.get(actor,view,1,1,pose))
  assert.equal(cycle.stats().bytes,0)
  cycle.stop()
  assert(cycle.stats().blocked)
})

test('dense private spans stop at the same 16 MiB ceiling and release every entry',()=>{
  const memory=new WebAssembly.Memory({initial:25,maximum:25})
  const pixels=new Uint8ClampedArray(memory.buffer,960000,pixelBytes)
  const depth=new Uint32Array(memory.buffer,280000,words)
  const cap=16*1024*1024,cache=ropeCycle(cap)
  const actor={descriptor:{abi:1}},view={yaw:0,matrix:new Array(12).fill(0)},pose=new Float32Array(336)
  for(let row=0;row<30;row++){
    pixels.fill(row)
    depth.fill(row)
    cache.save(actor,view,row,row,pose,pixels)
    assert(cache.stats().peak<=cap)
  }
  assert(cache.stats().blocked&&cache.stats().peak>cap*.8)
  assert.equal(cache.stats().bytes,0)
  assert(!cache.get(actor,view,1,1,pose))
})
