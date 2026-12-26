// Small synchronous ownership regressions. No real timers or device required.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createQualityEye,qualityKernels} from '../lib/quality-eye.js'
import {Clock,plane} from './playback-fixtures.mjs'

const bytes=readFileSync(new URL('../examples/characters/misa-eye-v3/r2.wasm',import.meta.url))
const profile={character:'eye-v3',kernel:'r2',hz:40,warm:true}
function fixture(options){
  const host=new Clock(),ctx=plane(),frames=[],errors=[]
  const p=createQualityEye(ctx,{profile,host,ownsSurface:true,now:()=>0,
    onSubmit:f=>frames.push(f.clip.id),onError:e=>errors.push(e),...options})
  return {p,host,ctx,frames,errors}
}
function empty({p,host,ctx,errors},state){
  const s=p.stats()
  assert.equal(s.state,state)
  assert.equal(s.quality.memory.wasmBytes,0)
  assert.equal(s.quality.memory.cacheBytes,0)
  assert.equal(s.quality.primed,null)
  assert.equal(s.quality.prepared,0)
  assert.equal(s.submissions+s.errors+ctx.flushes,0)
  assert.deepEqual(errors,[])
  assert(!host.timer&&!host.raf)
}

for(const method of ['play','prepare'])test('D3: '+method+' cannot publish after cancellation in read',()=>{
  for(const action of ['hide','dispose','pressure']){
    let first=true
    const f=fixture({read(){
      if(first){first=false;f.p[action]()}
      return bytes
    }})
    const {p}=f
    assert.equal(p[method](0),false)
    empty(f,{hide:'hidden',dispose:'disposed',pressure:'idle'}[action])
    assert.equal(p.stats().quality.kernels?.entries??0,0)
    if(action==='hide')p.show()
    if(action==='pressure'){
      assert(!p.prepare())
      assert(p.resume())
    }
    if(action==='dispose')assert(!p.play(6))
    else{
      assert(p.play(6))
      assert.deepEqual(f.frames,[6])
    }
    p.dispose()
    assert(!f.host.timer&&!f.host.raf)
  }
})

test('D3: a cleared cache rejects the pending checkout without erasing a newer entry',()=>{
  const closed=qualityKernels(()=>{closed.dispose();return bytes})
  assert.equal(closed.open(profile),null)
  assert.equal(closed.stats().entries,0)
  assert.throws(()=>closed.open(profile),/Disposed/)
  let first=true,fresh
  const cache=qualityKernels(()=>{
    if(first){
      first=false
      cache.pressure()
      fresh=cache.open(profile)
      throw Error('obsolete read')
    }
    return bytes
  })
  assert.equal(cache.open(profile),null)
  assert.deepEqual(cache.stats(),{capacity:2,entries:1,misses:1,hits:0,evictions:0})
  assert.notEqual(cache.open(profile).memory,fresh.memory)
  assert.equal(cache.stats().hits,1)
  cache.dispose()
})

test('a synchronous hide/show or pressure/resume cannot revive an interrupted selection',()=>{
  for(const action of ['hide','pressure']){
    const f=fixture({read(){
      if(action==='hide'){f.p.hide();f.p.show()}
      else{f.p.pressure();f.p.resume()}
      return bytes
    }})
    assert(!f.p.play(0))
    empty(f,'idle')
    f.p.dispose()
  }
})

test('newer selections survive late returns and exceptions from a superseded read',()=>{
  for(const method of ['play','prepare']){
    let first=true,selected
    const f=fixture({read(){
      if(first){
        first=false
        selected=f.p.play(6)
        if(method==='prepare')throw Error('obsolete read')
      }
      return bytes
    }})
    assert(!f.p[method](0))
    assert(selected)
    f.host.wake()
    assert.deepEqual(f.frames,[6,6])
    assert.deepEqual(f.errors,[])
    assert.equal(f.p.stats().quality.prepared,0)
    assert.equal(f.p.stats().quality.kernels.misses,1)
    f.p.dispose()
    assert(!f.host.timer&&!f.host.raf)
  }
})

test('an old owner cannot pressure or dispose the replacement using the same cache',()=>{
  let first=true
  const kernels=qualityKernels(()=>{
    if(first){
      first=false
      a.p.dispose()
      b.p.play(6)
      throw Error('obsolete owner')
    }
    return bytes
  })
  const a=fixture({kernels}),b=fixture({kernels})
  assert(!a.p.prepare())
  empty(a,'disposed')
  assert.equal(kernels.stats().entries,1)
  b.host.wake()
  assert.deepEqual(b.frames,[6,6])
  b.p.dispose()
  assert.equal(kernels.stats().entries,1)
  kernels.dispose()
})

test('all preparation clock reads, initialization and the dry render may cancel without publication',()=>{
  for(const phase of [1,2,3,'init','render']){
    let n=0
    const kernels=qualityKernels(()=>bytes),open=kernels.open
    const f=fixture({kernels,now(){if(++n===phase)f.p.dispose();return 0}})
    if(typeof phase==='string')kernels.open=(...args)=>{
      const wasm=open(...args)
      return {...wasm,[phase](...params){
        const result=wasm[phase](...params)
        f.p.dispose()
        return result
      }}
    }
    assert(!f.p.prepare())
    empty(f,'disposed')
    kernels.dispose()
  }
})

test('a current failure can retry from onError, and an invalid play cannot displace a valid clip',()=>{
  let fault=true,errors=0
  const f=fixture({read(){if(fault)throw Error('no data');return bytes},
    onError(){errors++;fault=false;f.p.play(6)}})
  assert.throws(()=>f.p.play(0),/no data/)
  empty(f,'idle')
  assert(!f.p.prepare())
  assert.equal(errors,1)
  assert.throws(()=>f.p.play(-1),/motion/)
  f.host.wake()
  assert.deepEqual(f.frames,[6,6])
  f.p.dispose()
})

test('an obsolete dry render can neither report failure nor release its nested selection',()=>{
  const kernels=qualityKernels(()=>bytes),open=kernels.open
  const f=fixture({kernels})
  kernels.open=(...args)=>{
    const wasm=open(...args)
    kernels.open=open
    return {...wasm,render(){
      f.p.play(6)
      throw Error('obsolete dry render')
    }}
  }
  assert(!f.p.prepare())
  assert.equal(f.p.stats().quality.primed,null)
  assert.equal(f.p.stats().quality.prepared,0)
  assert.equal(kernels.stats().hits,1)
  assert.deepEqual(f.errors,[])
  f.host.wake()
  assert.deepEqual(f.frames,[6,6])
  f.p.dispose()
  kernels.dispose()
})

test('reentry from a committed frame preserves the newer clock and stale callbacks stay cancelled',()=>{
  const ids=[]
  const f=fixture({read:()=>bytes,onSubmit(frame){
    ids.push(frame.clip.id)
    if(ids.length===1)f.p.play(6)
  }})
  assert(!f.p.play(0))
  const oldTimer=f.host.timer.fn,oldRaf=f.host.raf
  f.p.hide()
  assert(!f.host.timer&&!f.host.raf)
  f.p.show()
  oldTimer()
  oldRaf()
  f.host.wake()
  assert.deepEqual(ids,[0,6,6,6])
  f.p.dispose()
  assert(!f.host.timer&&!f.host.raf)
})
