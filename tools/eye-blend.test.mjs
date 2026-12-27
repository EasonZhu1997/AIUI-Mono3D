import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock,eyeKernel,plane} from './playback-fixtures.mjs'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {eyeLayout} from '../examples/characters/misa-360/direct.js'
import {duration360,motions360,Misa360} from '../examples/characters/misa-360/misa.js'
import {blendRigidPose} from '../lib/rigid-blend.js'

const stock=()=>eyeKernel('misa-eye-v3')
const row=(w,i=0)=>new Int16Array(w.memory.buffer,w.pose(i),324)
const depth=w=>Buffer.from(w.memory.buffer,eyeLayout.depth,480*352*4)
const scale=i=>i%4===3?10000:30000
function expected(from,to,t){
  const unpack=key=>Float32Array.from(key,(x,i)=>x/scale(i))
  const out=blendRigidPose(unpack(from),unpack(to),t*t*(3-2*t))
  return Int16Array.from(out,(x,i)=>Math.round(x*scale(i)))
}

test('small blend: last to first row, grow, interrupted fade, exact RGBA and depth',()=>{
  const host=new Clock(),ctx=plane(),w=eyeKernel(),mix=stock(),ref=new Misa360(stock())
  const yaw=.31,pitch=-.12,zoom=.91
  const p=createEyePlayback(ctx,w,{host,hz:40,yaw,pitch,zoom,blendWasm:mix})
  const saved=row(mix).slice(),first=row(w).slice(),last=row(w,1349).slice()
  function check(key){
    assert.equal(p.stats().errors,0,p.stats().lastError?.stack)
    assert.equal(p.stats().writer,'blend')
    row(ref.wasm).set(key)
    const rgba=ref.frame(0,0,yaw,pitch,zoom)
    assert(Buffer.from(ctx.bytes.buffer).equals(Buffer.from(rgba.buffer,rgba.byteOffset,rgba.byteLength)))
    assert(depth(mix).equals(depth(ref.wasm)))
    assert.deepEqual(row(mix),saved)
    assert.deepEqual(row(w),first)
    assert.deepEqual(row(w,1349),last)
  }
  p.play({id:7,offsetMs:299*1000/60})
  w.memory.grow(0)
  p.play(0,{blendMs:100})
  mix.memory.grow(0)
  host.wake()
  const cut=expected(last,row(w,1),.25)
  check(cut)
  p.play(7,{blendMs:100})
  check(cut)
  host.wake()
  check(expected(cut,row(w,1051),.25))
  p.dispose()
  assert.equal(host.timer,null)
})

// Retain the real source, scheduler and quantizer. Skip raster and upload
// for ownership tests; capture the precise input seen inside render().
function probe(options={}){
  const host=new Clock(),source=stock(),mix=stock(),calls=[],hooks={}
  const saved=row(mix).slice(),rgba=eyeLayout.rgba
  const ctx={
    createImageData(){hooks.create?.();return {data:{set(){}}}},
    putImageData(){hooks.put?.()},
    flush(){hooks.flush?.()}
  }
  const blendWasm={...mix,render(){
    calls.push(row(mix).slice())
    hooks.render?.()
    return rgba
  }}
  const p=createEyePlayback(ctx,{...source,render:()=>rgba},{host,hz:40,blendWasm,...options})
  p.play(0)
  p.play(1,{blendMs:200})
  function check(){assert.deepEqual(row(mix),saved)}
  return {p,host,source,mix,calls,hooks,check}
}

test('small blend: pin origins and successful cuts across failures, grow and nested render',()=>{
  const {p,host,source,mix,calls,hooks,check}=probe()
  let prior=row(source).slice()
  for(const id of [1,4,2,7,0]){
    if(id!==1){
      p.play(id,{blendMs:200})
      assert.deepEqual(calls.at(-1),prior)
    }
    for(let tick=1;tick<=5;tick++){
      host.wake()
      const target=row(source,id*150+Math.floor(1.5*tick))
      assert.deepEqual(calls.at(-1),expected(prior,target,tick/8))
      check()
    }
    prior=calls.at(-1)
    source.memory.grow(0)
    mix.memory.grow(0)
  }
  assert.equal(p.stats().errors,0)
  for(const phase of ['render','put','flush']){
    hooks[phase]=()=>{mix.memory.grow(0);throw Error(phase)}
    host.wake()
    delete hooks[phase]
    assert.equal(p.stats().lastError.message,phase)
    check()
    p.play(3,{blendMs:200})
    assert.deepEqual(calls.at(-1),prior)
  }
  let before,after
  hooks.render=()=>{
    delete hooks.render
    before=row(mix).slice()
    p.play(5,{blendMs:200})
    after=row(mix).slice()
  }
  host.wake()
  assert.notDeepEqual(before,prior)
  assert.deepEqual(after,before)
  assert.deepEqual(calls.at(-1),prior)
  check()
  assert.equal(p.stats().errors,3)
  p.dispose()
  assert.equal(host.timer,null)
  assert.equal(host.raf,null)
})

test('zero-weight source survives a second immediate cut after source memory growth',()=>{
  for(const options of [{},{onSubmit(){}}]){
    const {p,source,host,calls,check}=probe(options)
    // play(0), play(1, fade) displayed row 0 but the active clip is now 1.
    source.memory.grow(0)
    p.play(2,{blendMs:200})
    assert.deepEqual(calls.at(-1),row(source))
    host.wake()
    assert.deepEqual(calls.at(-1),expected(row(source),row(source,301),1/8))
    check()
    assert.equal(p.stats().errors,0)
    p.dispose()
  }
})

test('retained keys from submit, metrics and error frames survive later cuts and disposal',()=>{
  for(const channel of ['onSubmit','metrics','onError']){
    const held=[]
    function hold(key){
      if(source&&key?.length&&key.buffer!==source.memory.buffer)held.push([key,key.slice()])
    }
    const observers={
      onSubmit(frame,result){hold(result.poseKey);hold(frame.from?.poseKey)},
      metrics:{input(){},submit(_,key){hold(key)}},
      onError(_,{frame}){hold(frame.from?.poseKey)}
    }
    // Only collect keys after the initial two unblended draws.
    let source
    const options={[channel]:observers[channel]}
    const r=probe(options)
    source=r.source
    for(const id of [2,3,4,5]){
      r.host.wake()
      r.p.play(id,{blendMs:200})
      if(channel==='onError'){
        r.hooks.flush=()=>{throw Error('lost')}
        r.host.wake()
        delete r.hooks.flush
      }
      r.host.wake()
      r.check()
    }
    assert.equal(r.p.stats().errors,channel==='onError'?4:0)
    r.p.dispose()
    assert(held.length>=4)
    for(const [key,copy] of held)assert.deepEqual(key,copy)
  }
})

test('timed cuts follow the outgoing track through both ends of a looping playlist',()=>{
  const {p,host,source,calls,check}=probe()
  const clip=(id,index)=>({id,durationMs:100,blendMs:75,offsetMs:index*1000/60})
  p.play([clip(0,149),clip(7,298)])
  host.wake(100)
  host.wake(125)
  assert.deepEqual(calls.at(-1),expected(row(source,6),row(source,1349),1/3))
  host.wake(200)
  host.wake(225)
  assert.deepEqual(calls.at(-1),expected(row(source,1055),row(source,0),1/3))
  check()
  assert.equal(p.stats().errors,0)
  p.dispose()
})

test('an interrupted upload or non-finite post-draw clock cannot commit a failed key',()=>{
  const {p,host,calls,hooks,check}=probe()
  host.wake()
  const committed=calls.at(-1)
  const now=host.now.bind(host)
  hooks.flush=()=>{
    delete hooks.flush
    host.now=()=>{host.now=now;return NaN}
  }
  host.wake()
  assert.equal(p.stats().errors,1)
  assert.match(p.stats().lastError.message,/clock/)
  hooks.put=()=>{throw Error('upload')}
  host.wake()
  delete hooks.put
  assert.equal(p.stats().errors,2)
  p.play(4,{blendMs:200})
  assert.deepEqual(calls.at(-1),committed)
  check()
  p.dispose()
})

test('private mixers stay independent during nested cuts, host replacement and disposal',()=>{
  const a=probe(),b=probe()
  const saved=row(a.mix).slice()
  b.hooks.create=()=>{
    delete b.hooks.create
    b.source.memory.grow(0)
    b.p.hide()
  }
  b.host.wake()
  assert.equal(b.calls.length,0)
  assert.equal(b.host.timer,null)
  let restored
  a.hooks.put=()=>{
    delete a.hooks.put
    restored=row(a.mix).slice()
    b.p.show()
    a.p.play(3,{blendMs:200})
  }
  a.host.wake()
  assert.deepEqual(restored,saved)
  assert.deepEqual(b.calls.at(-1),expected(row(b.source),row(b.source,151),1/8))
  assert.deepEqual(a.calls.at(-1),row(a.source))
  a.hooks.render=()=>a.p.dispose()
  a.host.wake()
  assert.equal(a.p.stats().state,'disposed')
  assert.equal(a.host.timer,null)
  b.host.wake()
  assert.deepEqual(b.calls.at(-1),expected(row(b.source),row(b.source,153),2/8))
  assert.equal(b.p.stats().errors,0)
  a.check();b.check();b.p.dispose()
})

test('playlist eligibility follows duration, two-cut wrap, rejection, reset and reselection',()=>{
  // Exercise writer changes without allocating cache entries or rasterizing.
  const host=new Clock(),ctx={createImageData:()=>({data:{set(){}}}),putImageData(){}}
  const p=createEyePlayback(ctx,{...eyeKernel(),present:()=>0},{host,hz:40,reuse:{limit:1},
    blendWasm:{...stock(),render:()=>eyeLayout.rgba}})
  const clips=(ids,durationMs=100)=>ids.map(id=>({id,durationMs}))
  const short=clips([0,1,2]),long=clips([7,1,2])
  function choose(list,eligible){
    p.play(list)
    assert.equal(p.stats().eligible,eligible)
    assert.equal(p.stats().writer,eligible?'raster':'actor')
  }
  choose(short,false)
  choose(clips([0,1,2,0]),true)
  choose(clips([0,1,2,0,3,4]),false)
  choose(clips([0,1,0,2,3]),true)
  choose(clips([0,1,2],2499),false)
  choose(clips([0,1,2],2500),true)
  long[0].durationMs=4999
  choose(long,false)
  assert.throws(()=>p.play(1,{preserveTime:true}),/boundaries/)
  assert.equal(p.stats().eligible,false)
  long[0].durationMs=5000
  choose(long,true)
  p.play(short,{blendMs:50})
  host.wake()
  assert.equal(p.stats().writer,'blend')
  host.wake()
  assert.equal(p.stats().writer,'actor')
  p.hide();p.show();p.invalidate()
  assert.equal(p.stats().eligible,false)
  assert(p.select(7))
  assert(!p.select(7))
  p.pressure()
  assert(p.resume())
  assert.equal(p.stats().writer,'raster')
  assert.equal(p.stats().errors,0,p.stats().lastError?.stack)
  p.dispose()
})

test('stock, R2 and B motion ids have disjoint exact pose sets and contiguous bounds',()=>{
  const ref=stock(),owner=new Map()
  let next=0
  for(let id=0;id<motions360.length;id++){
    assert.equal(id*150,next)
    const end=next+duration360(id)*60
    for(;next<end;next++){
      const key=Buffer.from(ref.memory.buffer,ref.pose(next),648).toString('latin1')
      if(owner.has(key))assert.equal(owner.get(key),id,'shared pose invalidates eligibility shortcut')
      owner.set(key,id)
    }
  }
  for(const w of [ref,eyeKernel('r2'),eyeKernel('b')]){
    assert.throws(()=>w.pose(next),WebAssembly.RuntimeError)
    for(let i=0;i<next;i++){
      assert.equal(w.pose(i),w.pose(0)+648*i)
      assert.deepEqual(row(w,i),row(ref,i))
    }
  }
})
