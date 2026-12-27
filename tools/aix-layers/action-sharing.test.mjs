import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {getEventListeners} from 'node:events'
import {actionBank} from './runtime.js'
import {poseWriter} from './poses.js'
import {clientPins,planFor,sha} from './catalog.mjs'

const abort={name:'AbortError'}
function kernel(plan){
  const wasm=new WebAssembly.Instance(new WebAssembly.Module(plan.core[plan.name])).exports
  wasm.init()
  return wasm
}
function harness(t,plan){
  const {pack,kind,clips}=plan,wasm=kernel(plan)
  const pins=clientPins({...pack.manifest,kind,clips})
  const requests=[],published=[],digests=[]
  const bank=actionBank(wasm,pins,{storage:null,maxBytes:0,
    read(part){
      const gate=Promise.withResolvers()
      requests.push({part,gate})
      return gate.promise
    },
    digest(data){digests.push(data.byteLength);return sha(data)}
  })
  t.after(()=>bank.dispose())
  function release(batch){
    for(const {gate,part} of batch)gate.resolve(pack.chunks.get(part.sha256))
  }
  const select=(i,tag)=>bank.select(i,()=>published.push(tag))
  return {requests,published,digests,bank,select,release,wasm}
}
function idle(bank,requests){
  for(const {part} of requests)assert.equal(getEventListeners(part.signal,'abort').length,0)
  const s=bank.stats()
  for(const key of ['waiting','jobs','loads','queued','active','bytes','cacheBytes'])assert.equal(s[key],0,key)
  assert(!s.slot.pending&&!s.slot.loading)
}
const timed=planFor('Misa-eye-v3-timed')

for(const plan of [timed,planFor('Misa-TaiChi')]){
  test(plan.kind+' overlap uses one private assembly, with only the newest caller publishing',async t=>{
    const {requests,published,digests,bank,select,release,wasm}=harness(t,plan)
    const asset=plan.pack.manifest.assets[0]
    const first=assert.rejects(select(1,'first'),abort)
    await tick()
    const signals=requests.map(r=>r.part.signal)
    assert.equal(signals.length,asset.chunks.length)
    const second=assert.rejects(select(1,'second'),abort)
    const latest=select(1,'latest')
    latest.catch(()=>{})
    await Promise.all([first,second])
    await tick()
    assert.equal(requests.length,asset.chunks.length)
    assert(!signals.some(s=>s.aborted))
    assert.equal(bank.stats().bytes,asset.bytes)
    release(requests)
    assert.equal(await latest,true)
    assert.deepEqual(published,['latest'])
    assert.equal(bank.stats().receivedBytes,asset.bytes)
    assert.equal(digests.filter(n=>n===asset.bytes).length,1)
    // In-place Tai Chi deltas cannot be decoded twice. Compare the whole
    // motion area against a single install in a separate initialized kernel.
    const expected=kernel(plan)
    const original=Buffer.concat(asset.chunks.map(p=>plan.pack.chunks.get(p.sha256)))
    assert.equal(sha(original),asset.sha256)
    poseWriter(expected,plan.kind,plan.clips).install(1,original)
    const table=w=>sha(new Uint8Array(w.memory.buffer,1664000))
    assert.equal(table(wasm),table(expected))
    idle(bank,requests)
  })
}

for(const reason of ['pressure','core','different','dispose']){
  test(reason+' invalidates a shared request before the same key can be selected again',async t=>{
    const {requests,published,bank,select,release}=harness(t,timed)
    const one=assert.rejects(select(1,'one'),abort)
    const two=assert.rejects(select(1,'two'),abort)
    await tick()
    const old=requests.slice()
    assert.equal(old.length,2)
    if(reason==='different'){
      const other=assert.rejects(select(2,'other'),abort)
      await bank.pressure()
      await other
    }else if(reason==='core')assert.equal(await select(0,'core'),true)
    else await bank[reason]()
    await Promise.all([one,two])
    assert(old.every(({part})=>part.signal.aborted))
    if(reason==='dispose'){
      release(old)
      await tick()
      assert.deepEqual(published,[])
      await assert.rejects(bank.select(1),/closed/)
    }else{
      const at=requests.length
      const first=assert.rejects(select(1,'retry'),abort)
      await tick()
      old[0].gate.reject(Error('obsolete'))
      release(old.slice(1))
      await tick()
      const latest=select(1,'latest')
      latest.catch(()=>{})
      await first
      await tick()
      const current=requests.slice(at)
      assert.equal(current.length,2)
      release(current)
      assert.equal(await latest,true)
      assert.deepEqual(published,reason==='core'?['core','latest']:['latest'])
    }
    idle(bank,requests)
  })
}

test('a shared transport failure is retryable and publication can re-enter the bank',async t=>{
  const {requests,published,bank,select,release}=harness(t,timed)
  const fault=Error('read failed')
  const old=assert.rejects(select(1,'old'),abort)
  await tick()
  const failed=assert.rejects(select(1,'failed'),e=>e===fault)
  await old
  await tick()
  requests.at(-1).gate.reject(fault)
  release(requests.slice(0,-1))
  await failed
  assert.deepEqual(published,[])
  let same
  const retry=bank.select(1,()=>{same=select(1,'installed')})
  await tick()
  release(requests)
  assert(await retry)
  assert(await same)
  assert.deepEqual(published,['installed'])
  assert.equal(requests.length,4)
  idle(bank,requests)
})

test('an abort listener can replace the waiter for the incoming selection',async t=>{
  const {requests,published,bank,select,release}=harness(t,timed)
  const old=assert.rejects(select(1,'old'),abort)
  await tick()
  let reentrant
  requests[0].part.signal.addEventListener('abort',()=>{
    reentrant=select(2,'inside')
    reentrant.catch(()=>{})
  },{once:true})
  const stale=assert.rejects(select(2,'outside'),abort)
  await Promise.all([old,stale])
  await tick()
  assert.equal(requests.length,4)
  release(requests)
  assert(await reentrant)
  assert.deepEqual(published,['inside'])
  assert.equal(bank.stats().current,2)
  idle(bank,requests)
})
