import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {setImmediate as tick} from 'node:timers/promises'
import {CharacterRack,loadCharacter} from '../lib/character.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'

const {files,meta}=gymAssets()
const descriptor=meta.cast.find(d=>d.id==='boxing')
const raw=files.boxing,mismatch=/Character module mismatch/

test('reject oversized array-like character data before reading any elements',async()=>{
  let accesses=0
  const invalid={length:descriptor.bytes+1,get 0(){accesses++;return 0}}
  await assert.rejects(loadCharacter(descriptor,invalid),mismatch)
  assert.equal(accesses,0)
  await assert.rejects(loadCharacter(descriptor,Number.MAX_SAFE_INTEGER),mismatch)
})

test('stop an unbounded character iterator on its first extra element',async()=>{
  let closed=false
  function* extra(){
    try{
      yield* raw
      yield 0
      throw Error('read beyond the first extra element')
    }finally{closed=true}
  }
  await assert.rejects(loadCharacter(descriptor,extra()),mismatch)
  assert(closed)
  await assert.rejects(loadCharacter(descriptor,raw.subarray(1).values()),mismatch)
})

test('retain valid binary, array-like, iterable and foreign ArrayBuffer inputs',async t=>{
  const copy=new Uint8Array(raw)
  const foreign=runInNewContext('new Uint8Array(data).buffer',{data:copy})
  t.diagnostic(JSON.stringify({id:descriptor.id,bytes:descriptor.bytes,sha256:descriptor.sha256}))
  for(const data of [raw,copy,copy.buffer,foreign,new Uint8ClampedArray(copy),Array.from(copy),
    copy.values(),{...copy,length:copy.length}]){
    const actor=await loadCharacter(descriptor,data)
    assert.equal(actor.descriptor.meshTag,descriptor.meshTag)
    actor.dispose()
    assert.throws(()=>actor.frame(),/Disposed/)
  }
})

test('rejected asynchronous preparation cannot escape the synchronous contract',async t=>{
  const rack=new CharacterRack(meta.cast,d=>files[d.id])
  t.after(()=>rack.dispose())
  assert(await rack.select('original'))
  const front=rack.current,gate=Promise.withResolvers()
  let rejected,calls=0
  await assert.rejects(rack.select('boxing',actor=>{
    rejected=actor
    return gate.promise
  },assert.fail),/Prepare must be synchronous/)
  assert.throws(()=>rejected.frame(),/Disposed/)
  assert.equal(rack.current,front)
  assert.equal(rack.pending.size,0)
  assert(await rack.select('boxing'))
  const next=rack.current
  gate.reject(Error('rejected after a subsequent selection'))
  await tick()
  assert.equal(rack.current,next)
  await assert.rejects(rack.select('boxing',()=>({then(){calls++}})),/Prepare must be synchronous/)
  await tick()
  assert.equal(calls,0)
  assert.equal(rack.current,next)
  const fault=Error('synchronous failure')
  await assert.rejects(rack.select('boxing',()=>{throw fault}),e=>e===fault)
  assert.equal(rack.current,next)
})

test('instantiate exactly the verified subview immediately, leaving both neighbours intact',async t=>{
  const slab=new Uint8Array(raw.length+32).fill(0xa5)
  const view=slab.subarray(13,13+raw.length)
  view.set(raw)
  const before=slab.slice(),instantiate=WebAssembly.instantiate
  let called=0
  t.mock.method(WebAssembly,'instantiate',(input,imports)=>{
    called++
    assert.equal(input.buffer,slab.buffer)
    assert.equal(input.byteOffset,13)
    assert.equal(input.byteLength,descriptor.bytes)
    assert.deepEqual(input,view)
    return instantiate(input,imports)
  })
  const job=loadCharacter(descriptor,view)
  assert.equal(called,1)
  const actor=await job
  actor.dispose()
  assert.deepEqual(slab,before)
  await assert.rejects(loadCharacter(descriptor,slab),mismatch)
  await assert.rejects(loadCharacter(descriptor,slab.subarray(12,12+raw.length)),mismatch)
  const extra=slab.subarray(13,14+raw.length)
  Object.defineProperty(extra,'length',{value:raw.length})
  await assert.rejects(loadCharacter(descriptor,extra),mismatch)
  assert.equal(called,1)
  assert.deepEqual(slab,before)
})

test('a synchronous preparation can cancel and re-enter before a rejected outcome arrives',async t=>{
  const rack=new CharacterRack(meta.cast,d=>files[d.id])
  t.after(()=>rack.dispose())
  const late=Promise.withResolvers()
  let newer,obsolete
  await assert.rejects(rack.select('boxing',actor=>{
    obsolete=actor
    rack.cancel()
    newer=rack.select('boxing')
    return late.promise
  },assert.fail),/Prepare must be synchronous/)
  assert(await newer)
  const fresh=rack.current
  assert.notEqual(fresh,obsolete)
  late.reject(Error('obsolete preparation'))
  await tick()
  assert.equal(rack.current,fresh)
  assert.equal(rack.cache.size,1)
  assert.equal(rack.pending.size,0)
  assert.throws(()=>obsolete.frame(),/Disposed/)
})
