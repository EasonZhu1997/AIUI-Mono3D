import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as tick} from 'node:timers/promises'
import {getEventListeners} from 'node:events'
import {runInNewContext} from 'node:vm'
import {bundleModules} from '../bundle.mjs'
import {clientPins,planFor} from './catalog.mjs'
import {actionBank} from './runtime.js'
import {actionControls} from './controls.js'
import {poseWriter} from './poses.js'
import {actionSource} from './source.js'

const stock=planFor('Misa-360')
function harness(plan=stock,options={}){
  const {core,name,kind,clips,pack}=plan
  const wasm=new WebAssembly.Instance(new WebAssembly.Module(core[name])).exports
  wasm.init()
  const pins=clientPins({...pack.manifest,kind,clips})
  const read=p=>pack.chunks.get(p.sha256)
  const bank=actionBank(wasm,pins,{read,storage:null,...options})
  return {wasm,bank,pins}
}
function idle(stats){
  for(const key of ['active','queued','bytes','jobs','loads','waiting','cacheBytes'])assert.equal(stats[key],0,key)
  assert(!stats.opening&&!stats.slot.loading&&!stats.slot.pending)
}

test('pressure, replacement and disposal cancel stalled transports and disarm late results',{timeout:5000},async()=>{
  for(const reason of ['pressure','replace','dispose']){
    const gate=Promise.withResolvers(),signals=[],published=[]
    const {bank,wasm}=harness(stock,{read:part=>{
      signals.push(part.signal)
      return gate.promise.then(()=>stock.pack.chunks.get(part.sha256))
    }})
    const stale=bank.select(1,i=>published.push(i))
    const rejected=assert.rejects(stale,{name:'AbortError'})
    await tick()
    assert.equal(signals.length,2)
    assert(bank.stats().slot.loading)
    if(reason==='replace')await bank.select(0,i=>published.push(i))
    else await bank[reason]()
    await rejected
    for(const signal of signals){
      assert(signal.aborted)
      assert.equal(getEventListeners(signal,'abort').length,0)
    }
    gate.resolve()
    await tick()
    idle(bank.stats())
    assert.deepEqual(published,reason==='replace'?[0]:[])
    assert(!new Uint8Array(wasm.memory.buffer,wasm.pose(150),97200).some(Boolean))
    await bank.dispose()
    assert(bank.stats().closed&&bank.stats().disposed)
    await assert.rejects(bank.select(1),/closed/)
  }
})

test('failed switch keeps a live table. Re-entry, recovery and pressure retain one action',async()=>{
  for(const scenario of ['short','corrupt','oversize']){
    let fail=false
    const {bank,wasm}=harness(stock,{read:p=>{
      const data=stock.pack.chunks.get(p.sha256)
      if(!fail)return data
      if(scenario==='short')return data.subarray(1)
      if(scenario==='oversize')return Buffer.concat([data,Buffer.of(0)])
      const copy=Buffer.from(data)
      copy[0]^=1
      return copy
    }})
    await bank.select(1)
    const bytes=new Uint8Array(wasm.memory.buffer,wasm.pose(150),97200),snapshot=bytes.slice()
    fail=true
    await assert.rejects(bank.select(2),/SHA-256/)
    assert.deepEqual(bytes,snapshot)
    assert.equal(bank.stats().current,1)
    await bank.pressure()
    idle(bank.stats())
    assert.deepEqual(bytes,snapshot)
    assert.equal(bank.stats().activeBytes,97200)
    fail=false
    let next
    await bank.select(2,()=>{next=bank.select(7)})
    await next
    assert(!bytes.some(Boolean))
    assert.equal(bank.stats().current,7)
    assert.equal(bank.stats().activeBytes,194400)
    await bank.dispose()
    idle(bank.stats())
    assert.equal(bank.stats().activeBytes,0)
  }
})

test('a valid per-block digest cannot override an invalid complete action pin',async()=>{
  const {bank,pins,wasm}=harness()
  await bank.dispose()
  pins.assets[0].chunks.reverse()
  const mixed=actionBank(wasm,pins,{read:p=>stock.pack.chunks.get(p.sha256)})
  await assert.rejects(mixed.select(1),/asset length or SHA-256/)
  assert.equal(mixed.stats().current,0)
  await mixed.dispose()
})

test('table bounds and Tai Chi key order are checked before changing the active directory',async()=>{
  const plan=planFor('Misa-TaiChi'),{bank,wasm}=harness(plan)
  await bank.dispose()
  const writer=poseWriter(wasm,plan.kind,plan.clips)
  const data=i=>Buffer.concat(plan.pack.manifest.assets[i].chunks.map(c=>plan.pack.chunks.get(c.sha256)))
  writer.install(1,data(0))
  const memory=new Uint8Array(wasm.memory.buffer,1664000)
  const good=memory.slice()
  for(const m of [
    b=>b.writeUInt32LE(4,4),b=>b.writeUInt16LE(0,112),b=>b.writeUInt16LE(0,128),
    b=>b.writeUInt16LE(10000,128),b=>b.writeUInt32LE(b.length+16,108)
  ]){
    const bad=data(1)
    m(bad)
    assert.throws(()=>writer.install(2,bad),/Tai Chi/)
    assert.deepEqual(memory,good)
  }
  assert.throws(()=>writer.install(2,memory),/private/)
  assert.throws(()=>writer.install(-1,data(0)),/index/)
  writer.clear()
})

test('core cold open never asks for transport, crypto or storage, and a late key is ignored',async()=>{
  let probes=0,pressed=0
  const {wasm,bank,pins}=harness()
  await bank.dispose()
  const ui=actionControls({setData(){}},wasm,pins,{
    get wx(){probes++;throw Error('unavailable')},
    get storage(){probes++;throw Error('unavailable')}
  },()=>pressed++,{hint:'ok',loading:'wait',error:'failed'},assert.fail)
  ui.pressure()
  ui.dispose()
  assert.equal(ui.key({code:'ArrowDown'}),false)
  assert.equal(probes,0)
  assert.equal(pressed,0)
  const script=bundleModules(['lib/asset-io.js','tools/aix-layers/source.js'])
  const denied=runInNewContext(script+'\nactionSource({read(){throw Error("network reached")}})',{crypto:null})
  assert.throws(()=>denied.assets.readChunk({}),/SHA-256 unavailable/)
})

test('store pressure during delayed put cannot restore RAM behind the clear',async()=>{
  const source=actionSource({storage:null})
  const [hash,bytes]=stock.pack.chunks.entries().next().value
  const {store}=source.assets
  assert.equal(await store.get(hash,bytes.length),null)
  const stale=store.put(hash,bytes)
  await source.pressure()
  assert.equal(await stale,false)
  assert.equal(await source.usage(),0)
  assert(await store.put(hash,bytes))
  assert.equal(await source.usage(),bytes.length)
  await source.dispose()
  assert.equal(source.stats().cacheBytes,0)
})
