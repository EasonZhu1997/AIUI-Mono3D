// Explicit offline test. Requires the pinned misa-live compiler and a C++17 compiler.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import * as compiler from '../examples/characters/misa-360/compile.mjs'
import {DirectMisa} from '../examples/characters/misa-360/direct.js'
import {model,clips} from '../examples/characters/misa-eye-v3/model.mjs'
import {orbitMasks} from '../examples/characters/misa-eye-v3/orbit-masks.mjs'
import {eyeKernel} from './playback-fixtures.mjs'
import {color,depth,transferStage,view} from './raster-transfer-fixtures.mjs'

const full=process.env.MONO3D_ALL==='1',mesh=model(),rows=clips()
const raw=readFileSync(new URL('../examples/characters/misa-eye-v3/r2.wasm',import.meta.url))
const open=b=>new WebAssembly.Instance(new WebAssembly.Module(b)).exports
const hash=b=>createHash('sha256').update(b).digest('hex')
const f32=new Float32Array(1),words=new Uint32Array(f32.buffer)
function next(v,d){f32[0]=v;words[0]+=d;return f32[0]}

test('orbit builds are explicit, bounded and independent of the original R2 and previous experimental conversion',()=>{
  assert.equal(typeof compiler.orbitKernels,'function')
  assert(compiler.optimized(mesh,rows,'r2').equals(raw))
  for(const clip of [-1,8,1.5,NaN,Infinity,null])
    assert.throws(()=>compiler.orbitKernels(mesh,rows,{clip}),/orbit/)
  for(const n of [-2,0,1,3,NaN,128])
    assert.throws(()=>compiler.orbitKernels(mesh,rows,{clip:0,subdivisions:n}),/orbit/)
  for(const threads of [0,5,1.5])
    assert.throws(()=>compiler.orbitKernels(mesh,rows,{clip:0,threads}),/orbit/)
  const bad=Buffer.from(rows);bad[0]^=1
  assert.throws(()=>compiler.orbitKernels(mesh,bad,{clip:0}),/Mismatched/)
})

test('the interval sweep preserves ties, narrow faces and holes in the original mask, including the 300-row clip',()=>{
  const synthetic=Buffer.alloc(16+869*28+6000),poses=Buffer.alloc(1350*648),sectors=Buffer.alloc(131072)
  for(let k=1050;k<1350;k++){
    for(const j of [0,5,10])poses.writeInt16LE(30000,k*648+j*2)
    poses.writeInt16LE(10780,k*648+14)
  }
  const cover=[[-.38,.38,.35],[.50,.04,.35],[-.35,-.46,.35]]
  const small=[[-.03,.03,-.5],[.03,.01,-.5],[0,-.03,-.5]]
  const thin=[[0,.03,-.5],[0,.01,-.5],[0,-.03,-.5]]
  for(const [i,p] of [...cover,...cover,...small,...thin].entries()){
    p.forEach((v,j)=>synthetic.writeFloatLE(v,16+i*28+j*4))
    synthetic.writeUInt16LE(i,16+869*28+i*2)
  }
  for(let part=0;part<4;part++){
    const off=7*16384+part*4096
    sectors[off]=15
    sectors[off+128]=4
  }
  // Two subdivisions conservatively keep the tiny triangle. Use tighter
  // bounds to exercise a strict rejection as well as the tie.
  for(const {groups,parts} of orbitMasks(synthetic,poses,sectors,{clip:7,subdivisions:8,threads:2})){
    const table=Buffer.concat(parts.slice(1).map(([,data])=>data))
    for(let part=0;part<groups;part++){
      // Equal depth must never discard either potential winner. Only the
      // strictly hidden small triangle can go. A singular face stays.
      assert.equal(table[part*4096],11)
      assert.equal(table[part*4096+128],4)
    }
  }
})

test('continuous yaw masks keep R2 ordering, clips, guard returns, f32 boundaries and exact RGBA and depth',t=>{
  const clip=6,from=clip*150,opts={clip,subdivisions:full?64:2}
  const files=process.env.MONO3D_ORBIT_DIR
  const variants=files?[4,8,32].map(groups=>({groups,bytes:readFileSync(files+'/orbit-'+clip+'-'+groups+'.wasm')})):
    compiler.orbitKernels(mesh,rows,opts)
  const r2=open(raw),stock=eyeKernel('misa-eye-v3')
  const list=variants.map(({bytes,groups})=>{
    const w=open(bytes)
    assert.deepEqual(Object.keys(w),Object.keys(r2))
    assert.equal(w.memory.buffer.byteLength,(groups===32?45:43)*65536)
    const mem=w.memory.buffer
    assert.deepEqual([...new Uint32Array(mem,141536,5)],[0x3142524f,from,150,groups,202768])
    let refined=false
    for(let part=0;part<groups;part++){
      const at=groups===32?2818048+4096*part:part?248384+(part-1)*4096:141568
      const q=Math.floor(part*4/groups)
      const table=new Uint32Array(mem,at,1024),orig=new Uint32Array(mem,202768+4096*q,1024)
      for(let j=0;j<table.length;j++)assert.equal(table[j]&~orig[j],0)
      if(!table.every((bits,j)=>bits===orig[j]))refined=true
    }
    if(full)assert(refined,'full sweep must actually remove hidden work')
    t.diagnostic(JSON.stringify({groups,bytes:bytes.length,sha256:hash(bytes)}))
    return w
  })
  assert.deepEqual(variants.map(v=>v.groups),[4,8,32])
  for(const w of [r2,stock,...list])w.init()
  let n=0
  const packed=(w,p)=>{
    if(!p)return Buffer.alloc(0)
    if(p===2540000)return Buffer.from(w.memory.buffer,p,192*352*4)
    assert.equal(p,74000)
    const [,,width,height]=new Int32Array(w.memory.buffer,p,4)
    return Buffer.concat([Buffer.from(w.memory.buffer,p,16),Buffer.from(w.memory.buffer,2540000,width*height*4)])
  }
  function check(k,a,b,c=1,d=0,z=.95,save=false){
    const v=[k,a,b,c,d,z],expected=r2.present(...v,save)
    stock.render(...v,480,352)
    assert(color(r2).equals(color(stock))&&depth(r2).equals(depth(stock)),'original and stock '+v)
    const buf=packed(r2,expected)
    for(const w of list){
      const p=w.present(...v,save)
      assert.equal(p,expected)
      assert(packed(w,p).equals(buf))
      assert(color(w).equals(color(r2))&&depth(w).equals(depth(r2)),'candidate sample '+v)
    }
    n++
  }
  for(let k=0;k<1350;k+=full?1:41){
    const a=k*.0371,p=Math.sin(k*.017)
    check(k,Math.cos(a),Math.sin(a),1,0,.95,true)
    check(k,Math.cos(a),Math.sin(a),Math.cos(p),Math.sin(p),[.0001,.95,1.025,4][k%4])
  }
  // Cross every ratio boundary from both sides. Include all octants,
  // axes and values a few f32 units on either side of the norm guard.
  for(let j=0;j<8;j++)for(const ratio of [0,.09849140335716425,.3033466836073424,.5345111359507916,.8206787908286602,1])
    for(const delta of [-1,0,1])for(const radius of (full?[.9999993,.9999996,1,1.0000004,1.0000007]:[1])){
      const r=ratio===0?0:next(ratio,delta)
      let a=radius/Math.sqrt(1+r*r),b=a*r
      if(j&1)[a,b]=[b,a]
      if(j&2)a=-a
      if(j&4)b=-b
      check(from+n%150,a,b,1,0,.95,n%2===0)
    }
  for(let k=from;k<from+150;k+=full?1:11){
    const a=k*.08107
    for(const z of [next(.95,-1),next(.95,1),1.025,4])check(k,Math.cos(a),Math.sin(a),1,0,z,true)
    for(const dims of [[1,1],[73,147],[479,351]]){
      const args=[k,Math.cos(a),Math.sin(a),1,0,4,...dims],size=4*dims[0]*dims[1]
      r2.render(...args)
      for(const w of list){
        w.render(...args)
        assert(color(w).subarray(0,size).equals(color(r2).subarray(0,size)))
        assert(depth(w).subarray(0,size).equals(depth(r2).subarray(0,size)))
      }
    }
  }
  for(const w of [r2,...list]){
    for(const k of [-1,1350])assert.throws(()=>w.present(k,1,0,1,0,.95,0),WebAssembly.RuntimeError)
    for(const value of [NaN,Infinity,-Infinity])
      assert.throws(()=>w.present(970,value,1,1,0,.95,0),WebAssembly.RuntimeError)
    for(const dims of [[0,1],[1,0],[481,352],[480,353]])
      assert.throws(()=>w.render(970,1,0,1,0,.95,...dims),WebAssembly.RuntimeError)
  }
  // Wipe only the new table in disposable instances. A fixed camera,
  // another clip, pitch, zoom or non-unit direction must not consult it.
  for(const {bytes,groups} of variants){
    const w=open(bytes),mem=w.memory.buffer
    w.init()
    if(groups===32)new Uint8Array(mem,2818048,32*4096).fill(0)
    else{
      new Uint8Array(mem,141568,4096).fill(0)
      new Uint8Array(mem,248384,(groups-1)*4096).fill(0)
    }
    const a=Math.cos(.51),b=Math.sin(.51)
    for(let k=900;k<1050;k+=5){
      w.render(k,a,b,1,0,.95,480,352)
      assert(!color(w).some(Boolean))
    }
    for(const args of [[899,a,b,1,0,.95],[1050,a,b,1,0,.95],[923,a,b,1,0,1.025],
      [923,Math.cos(Math.PI/2),1,1,0,.95],[923,a,b,Math.cos(.3),Math.sin(.3),.95],
      [923,a*1.01,b*1.01,1,0,.95]]){
      for(const s of [r2,w])s.render(...args,480,352)
      assert(color(w).some(Boolean)&&color(w).equals(color(r2))&&depth(w).equals(depth(r2)))
    }
    new Uint32Array(mem,141536,1)[0]=0
    assert.throws(()=>w.init(),WebAssembly.RuntimeError)
  }
  t.diagnostic('matching samples '+n+' per variant plus clipped views')

  // A fixed-view cache hit owns a picture, not a new live depth plane.
  // Preserve both the old working buffers and the current on-screen image.
  const actors=[raw,variants[1].bytes].map(bytes=>({actor:new DirectMisa(open(bytes)),ctx:transferStage()}))
  function submit(time,yaw,hit){
    const k=from+Math.floor(time%2.5*60+1e-6)%150
    stock.render(k,Math.cos(yaw),Math.sin(yaw),1,0,.95,480,352)
    for(const {actor,ctx} of actors){
      assert.equal(actor.sample(clip,time,yaw,0,.95),k)
      actor.paint(ctx,clip,time,yaw,0,.95)
      ctx.flush()
      assert.equal(actor.recalled,hit)
      assert(view(ctx.pixels).equals(color(stock)))
      for(const plane of [color,depth]){
        assert(plane(actor.wasm).equals(plane(actors[0].actor.wasm)))
        assert.equal(plane(actor.wasm).equals(plane(stock)),!hit)
      }
    }
  }
  for(let j=0;j<10;j++)submit(j/48,Math.PI/2,false)
  submit(2.5+4/48,Math.PI/2,true)
  for(const {actor} of actors)actor.wasm.memory.grow(0)
  for(let j=1;j<=8;j++)submit(2.5+(4+j)/48,Math.PI/2+j*Math.PI/360,false)
  assert.deepEqual(actors[0].ctx.traffic,actors[1].ctx.traffic)
  assert.equal(actors[0].ctx.traffic.flushes,19)
  for(const {actor} of actors)actor.dispose()
})
