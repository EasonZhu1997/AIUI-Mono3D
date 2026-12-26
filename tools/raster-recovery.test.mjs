import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {RasterCache,loadMono3D,pixelBytes,workBytes} from 'aiui-mono3d'
import {transform} from '../lib/matrix.js'

const state=()=>({geometry:1,material:1,lighting:1,depthState:1,generation:1,camera:[0,1,2],
  width:4,rgba:new Uint32Array(12),depth:new Uint32Array(12)})
const frame=(value,serial=0)=>({serial,poseKey:Uint8Array.of(value)})
function paint(s,v){
  s.rgba.fill(v)
  s.depth.fill(0x7fc00000+v) // Distinct NaN payloads must survive bit for bit.
}
function verify(s,v){
  assert(s.rgba.every(n=>n===v))
  assert(s.depth.every(n=>n===0x7fc00000+v))
}

test('invalid foreground inputs throw before rendering, invalid speculation never escapes',()=>{
  const c=new RasterCache(),s=state(),f=frame(1)
  c.draw(f,s,()=>paint(s,1))
  const bytes=c.bytes
  let calls=0
  for(const bad of [null,{}, ...[{camera:[NaN]},{camera:[]},{camera:new DataView(new ArrayBuffer(8))},
    {camera:new Array(65).fill(0)},{camera:[Infinity]},{generation:NaN},{geometry:null},
    {width:0},{width:5},{depth:s.rgba},{depth:new Uint32Array(8)}].map(v=>({...s,...v}))]){
    assert.equal(c.warm(frame(2),bad,()=>calls++),false)
    assert.match(c.lastError,/warm/)
    assert.throws(()=>c.draw(f,bad,()=>calls++),RangeError)
    assert(c.draw(f,s,()=>calls++).hit)
    assert.equal(c.bytes,bytes)
  }
  for(const bad of [null,frame(2,NaN),frame(2,-1)])assert(!c.warm(bad,s,()=>calls++))
  assert(!c.blocked)
  assert(c.warm(frame(3),s,()=>paint(s,3)))
  assert.equal(calls,0)
  verify(s,1)
})

test('warm errors restore planes, preserve foreground hits and suspend broken speculation only',()=>{
  for(const bad of [()=>{throw Error('kernel bug')},()=>{throw RangeError('bad projection')},
    ()=>({w:5}),()=>({x:-1}),()=>Promise.resolve(),()=>{throw Object.create(null)}]){
    const c=new RasterCache(),s=state(),f=frame(7)
    c.draw(f,s,()=>paint(s,7))
    assert(c.draw(f,s,assert.fail).hit)
    const bytes=c.bytes
    let calls=0
    for(let i=0;i<10;i++)assert(!c.warm(frame(3),s,()=>{
      calls++
      paint(s,3)
      return bad()
    }))
    assert.equal(calls,1)
    verify(s,7)
    assert.equal(c.bytes,bytes)
    assert(!c.blocked&&c.stats().warmBlocked)
    assert.match(c.stats().lastError,/warm/)
    assert(c.draw(f,s,assert.fail).hit)
    assert.deepEqual([c.hits,c.misses],[2,1])
    assert(!c.draw(frame(3),s,()=>paint(s,13)).hit)
    verify(s,13)
    assert(c.resume())
    assert(c.warm(frame(4),s,()=>paint(s,4)))
    verify(s,13)
  }
})

test('failed or invalidated renders cannot poison a later lookup',()=>{
  for(const bad of [()=>{throw Error('defect')},()=>({x:4}),()=>({then(){}}),
    (c,s,f)=>{s.camera[0]++},(c,s,f)=>{f.poseKey[0]++},(c,s,f)=>{c.draw(f,s,assert.fail)}]){
    const c=new RasterCache(),s=state(),f=frame(1)
    assert.throws(()=>c.draw(f,s,()=>bad(c,s,f)))
    assert.equal(c.bytes,0)
    assert(!c.blocked)
    assert(!c.draw(f,s,()=>paint(s,11)).hit)
    assert(c.draw(f,s,assert.fail).hit)
    verify(s,11)
    assert(!c.warm(frame(9),s,()=>{paint(s,2);c.clear()}))
    verify(s,11)
    assert.equal(c.bytes,0)
    assert(!c.draw(f,s,()=>{paint(s,12);c.pressure()}).hit)
    assert(c.blocked&&!c.bytes)
    assert(!c.draw(f,s,()=>paint(s,13)).hit)
  }
})

test('allocation signals and host pressure block refills until explicit recovery',()=>{
  for(const error of [RangeError('allocation'),RangeError('Array buffer allocation failed'),
    Object.assign(Error('heap'),{code:'ENOMEM'}),Object.assign(Error('heap'),{name:'OutOfMemoryError'})]){
    const s=state(),f=frame(1),c=new RasterCache()
    c.draw(f,s,()=>paint(s,1))
    assert(!c.warm(frame(2),s,()=>{paint(s,2);throw error}))
    verify(s,1)
    assert.equal(c.stats().blockedReason,'allocation')
    assert(c.blocked)
    c.clear()
    for(let i=0;i<100;i++)assert(!c.draw(f,s,()=>paint(s,2)).hit)
    assert.equal(c.bytes,0)
    assert.equal(c.state,null)
    assert(c.resume())
    assert(!c.blocked&&c.blockedReason===null)
    assert(!c.draw(f,s,()=>paint(s,3)).hit)
    assert(c.draw(f,s,assert.fail).hit)
    c.pressure()
    assert.equal(c.stats().blockedReason,'pressure')
    assert.equal(c.bytes,0)
    assert(c.resume())
    assert.throws(()=>c.draw(f,s,()=>{throw error}),error)
    assert(c.blocked) // A failed foreground render must never appear committed.
    c.dispose();c.dispose()
    assert(c.stats().disposed&&!c.resume())
    assert(!c.warm(f,s,assert.fail))
    assert.throws(()=>c.draw(f,s,assert.fail),/Disposed/)
  }
})

test('actual color/depth allocation failure falls back once without retrying per frame',()=>{
  // Scope the fault to this process and the exact, validated two-plane size.
  for(const warm of [false,true]){
    const c=new RasterCache(),s=state(),f=frame(1),g=frame(2)
    c.draw(f,s,()=>paint(s,1))
    const Native=globalThis.ArrayBuffer
    let allocations=0
    try{
      globalThis.ArrayBuffer=new Proxy(Native,{construct(Target,args){
        if(args[0]===96){allocations++;throw RangeError('simulated budget failure')}
        return Reflect.construct(Target,args)
      }})
      if(warm)assert(!c.warm(g,s,()=>paint(s,2)))
      else assert(!c.draw(g,s,()=>paint(s,2)).hit)
      verify(s,warm?1:2)
      assert.equal(c.blockedReason,'allocation')
      for(let i=0;i<5;i++)assert(!c.draw(g,s,()=>paint(s,2)).hit)
    }finally{globalThis.ArrayBuffer=Native}
    assert.equal(allocations,1)
    assert.equal(c.bytes,0)
    assert(c.resume())
    assert(!c.draw(g,s,()=>paint(s,2)).hit)
    assert(c.draw(g,s,assert.fail).hit)
  }
})

test('a missing or exhausted view implementation never loses the foreground draw',()=>{
  const Native=globalThis.DataView
  try{
    for(const fault of [undefined,new Proxy(Native,{construct(){throw RangeError('allocation')}})]){
      const s=state(),c=new RasterCache(),f=frame(1)
      globalThis.DataView=fault
      assert(!c.draw(f,s,()=>paint(s,7)).hit)
      verify(s,7)
      if(fault)assert.equal(c.blockedReason,'allocation')
      else assert.equal(c.skippedKeys,1)
      globalThis.DataView=Native
      c.resume()
      assert(!c.draw(f,s,()=>paint(s,9)).hit)
      assert(c.draw(f,s,assert.fail).hit)
      verify(s,9)
    }
  }finally{globalThis.DataView=Native}
})

test('detached warm planes are discarded and a new memory domain recovers cleanly',()=>{
  const m=new WebAssembly.Memory({initial:1}),s=state(),c=new RasterCache()
  function bind(){
    s.rgba=new Uint32Array(m.buffer,0,12)
    s.depth=new Uint32Array(m.buffer,48,12)
  }
  bind()
  c.draw(frame(1),s,()=>paint(s,1))
  assert(!c.warm(frame(2),s,()=>{m.grow(0)}))
  assert.match(c.lastError,/detached/)
  assert(!c.blocked&&!c.bytes)
  bind()
  assert(!c.draw(frame(2),s,()=>paint(s,2)).hit)
  assert(c.warm(frame(1),s,()=>paint(s,1)))
  verify(s,2)
})

test('repeated version switches, pressure and resume keep the cache within budget',()=>{
  const s=state(),c=new RasterCache({limit:2048})
  for(let i=0;i<1000;i++){
    s.generation=i
    for(let j=0;j<10;j++){
      const f=frame(j,j)
      assert(!c.draw(f,s,()=>paint(s,j)).hit)
      assert(c.draw(f,s,assert.fail).hit)
      verify(s,j)
      assert(c.bytes<=c.limit)
    }
    c.pressure()
    assert(!c.front&&!c.state&&!c.views&&!c.tables.size&&!c.bytes)
    assert(c.resume())
  }
  assert(c.peak<=c.limit)
  assert.equal(c.hits,10000)
})

test('colliding keys coexist through promotion, eviction and unaligned comparisons',()=>{
  // Force the two-word index to coincide by cancelling the first word at
  // the second XOR. The stored bytes, type and segment must still decide.
  const word=x=>Math.imul(2166136261^x,16777619)
  const make=(i,offset=0)=>{
    const bytes=new Uint8Array(new ArrayBuffer(8+offset),offset,8)
    const d=new DataView(bytes.buffer,offset,8)
    d.setUint32(0,i,true)
    d.setUint32(4,word(i)^word(0),true)
    return bytes
  }
  const c=new RasterCache(),s=state()
  for(const [i,serial,hit] of [[0,0,false],[1,0,false],[2,0,false],[1,1,true],[2,2,true],
    [1,3,true],[0,3,false],[2,4,true],[0,5,true],[1,5,true],[1,0,false]]){
    const result=c.draw({serial,poseKey:make(i,serial%2)},s,()=>paint(s,i+1))
    assert.equal(result.hit,hit)
    verify(s,i+1)
  }
  const asWords=new Uint32Array(make(1).buffer)
  assert(!c.draw({serial:0,poseKey:asWords},s,()=>paint(s,8)).hit)
  assert(c.draw({serial:0,poseKey:make(1)},s,assert.fail).hit)
  verify(s,2)
  c.clear()
  assert.equal(c.bytes,0)
})

test('large, odd-sized keys are exact, charged and explicitly skipped outside the budget',()=>{
  const s=state(),f={serial:0,poseKey:new Uint8Array(4097)},c=new RasterCache()
  c.draw(f,s,()=>paint(s,1))
  const cost=4097+8*12+256
  assert.equal(c.bytes,cost)
  assert(c.draw(f,s,assert.fail).hit)
  f.poseKey[4096]++
  assert(!c.draw(f,s,()=>paint(s,2)).hit)
  f.poseKey[4096]--
  assert(c.draw(f,s,assert.fail).hit)
  verify(s,1)
  for(const limit of [1,cost-1,cost]){
    const tiny=new RasterCache({limit})
    tiny.draw(f,s,()=>paint(s,4))
    assert.equal(tiny.draw(f,s,()=>paint(s,4)).hit,limit===cost)
    assert(tiny.peak<=limit&&!tiny.blocked)
    if(limit<cost)assert(tiny.skippedKeys||tiny.budgetSkips)
  }
  for(const k of ['row',null,new Uint8Array(0)])assert(!c.draw({serial:0,poseKey:k},s,()=>paint(s,4)).hit)
  assert.equal(c.stats().skippedKeys,3)
})

test('mutable public planes restore by default, retained mode is strictly opt-in',()=>{
  const s=state(),c=new RasterCache(),f=frame(1)
  assert(!c.draw(f,s,()=>paint(s,7)).hit)
  paint(s,4)
  assert(!c.draw(f,s,assert.fail).unchanged)
  verify(s,7)
  assert(c.draw(f,s,assert.fail,true).unchanged)
  s.camera[0]=-0
  assert(!c.draw(f,s,()=>paint(s,6),true).hit)
  s.generation++
  assert(!c.draw(f,s,()=>paint(s,5),true).hit)
  assert(!c.draw(frame(2),s,()=>paint(s,8),true).hit)
  assert(!c.draw(f,s,assert.fail,true).unchanged)
  verify(s,5)
  assert.equal(c.unchanged,1)
})

test('Wasm growth rebinds once and 2x/transition passes bypass cached 1x planes',async()=>{
  const bytes=readFileSync(new URL('../assets/mono3d.wasm',import.meta.url))
  const scratch=65536,out=scratch+workBytes(2)
  const m=new WebAssembly.Memory({initial:70,maximum:72}),r=await loadMono3D(bytes,m,scratch,out)
  const mesh={vertices:4096,indices:8192,count:3,length:3}
  const s=state(),c=new RasterCache(),f=frame(1)
  function draw(renderer){
    new Uint16Array(m.buffer,mesh.indices,3).set([0,1,2])
    new Float32Array(m.buffer,mesh.vertices,12).set([-.5,-.25,-2,211,.5,-.25,-2,211,0,.35,-2,211])
    renderer.draw(mesh,transform(),500)
  }
  const compare=(scale,pass)=>{
    r.begin(scale)
    draw(r)
    r.finish()
    const color=r.pixels.slice(),depth=new Uint8Array(m.buffer,scratch,pixelBytes*scale*scale).slice()
    assert(color.some(Boolean)&&depth.some(Boolean))
    pass()
    assert.deepEqual(r.pixels,color)
    assert.deepEqual(new Uint8Array(m.buffer,scratch,depth.length),depth)
  }
  compare(1,()=>assert(!r.renderPose(c,f,s,draw).hit))
  const old=r.planes
  assert(r.renderPose(c,f,s,assert.fail).hit)
  assert.equal(r.planes,old)
  assert(!r.renderPose(c,f,s,assert.fail,{warm:true,scale:2}))
  assert(c.bytes)
  compare(2,()=>assert(!r.renderPose(c,f,s,draw,{scale:2}).hit))
  assert.equal(c.scale2Clears,1)
  assert.equal(c.bytes,0)
  assert(!r.renderPose(c,f,s,draw).hit)
  assert(!r.renderPose(c,{...f,from:f},s,draw).hit)
  assert(!c.bytes)
  for(const pages of [0,1]){
    const pixels=r.pixels
    m.grow(pages)
    if(!pages)r.begin(1)
    assert(!r.renderPose(c,f,s,draw).hit)
    assert.notEqual(r.pixels,pixels)
    assert.equal(r.pixels.buffer,m.buffer)
    assert.equal(r.planes.depth.buffer,m.buffer)
    compare(1,()=>assert(r.renderPose(c,f,s,assert.fail).hit))
  }
  m.grow(0)
  r.out=scratch
  assert.throws(()=>r.begin(),/storage/)
})
