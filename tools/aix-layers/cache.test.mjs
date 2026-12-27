import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {connectActionCache} from './browser.js'
import {cacheChannel,inkCache,decodeBody,encodeBody} from './ink-cache.js'
import {planFor} from './catalog.mjs'
import {actionSource} from './source.js'
import {actionBank} from './runtime.js'
import {actionControls} from './controls.js'

const plan=planFor('Misa-360'),{pack}=plan
const manifest={...pack.manifest,schema:cacheChannel,chunkBytes:65536,clips:plan.clips,kind:plan.kind}
const [hash,data]=pack.chunks.entries().next().value

function directory(){
  const files=new Map()
  const dir={
    keys:()=>files.keys(),
    getFileHandle(name,{create}){
      if(!files.has(name)&&!create)throw Object.assign(Error('missing'),{name:'NotFoundError'})
      return {
        getFile(){
          const copy=files.get(name).slice()
          return {size:copy.length,arrayBuffer:()=>copy.buffer}
        },
        createWritable(){
          let temp
          return {
            write(bytes){temp=Uint8Array.from(bytes)},
            close(){files.set(name,temp)}
          }
        }
      }
    },
    removeEntry:name=>files.delete(name)
  }
  return {files,getDirectory:()=>({getDirectoryHandle:()=>dir})}
}
async function mount(storage,read){
  const hostCache=inkCache(),previous=()=>{}
  const page={postMessage:data=>queueMicrotask(()=>view.onMessage({origin:'ink-js',data}))}
  const view={isDestroyed:()=>false,onMessage:previous,
    dispatchMessageEvent:(data,origin)=>hostCache.receive(page,{data,origin})}
  const host=await connectActionCache(view,manifest,{storage})
  const wasm=new WebAssembly.Instance(new WebAssembly.Module(plan.core[plan.name])).exports
  wasm.init()
  const bank=actionBank(wasm,manifest,{hostCache,read})
  async function close(){
    await bank.dispose()
    await host.dispose()
    assert.equal(view.onMessage,previous)
    assert.equal(bank.stats().waiting,0)
    assert.equal(host.stats().active,0)
  }
  return {bank,host,close,hostCache}
}

test('browser store survives a new session, rejects a damaged cache and refills only missing bytes',async()=>{
  for(const fault of ['truncated','same length']){
    const storage=directory()
    let calls=0
    const read=p=>{calls++;return pack.chunks.get(p.sha256)}
    const first=await mount(storage,read)
    assert(await first.bank.select(1))
    assert.equal(first.bank.stats().mode,'browser-opfs')
    assert.equal(calls,2)
    assert.equal(await first.host.usage(),97200)
    await first.close()
    const second=await mount(storage)
    assert(await second.bank.select(1))
    assert.equal(second.bank.stats().requests,0)
    assert.equal(second.bank.stats().hits,2)
    await second.close()
    if(fault==='truncated')storage.files.set(hash,storage.files.get(hash).slice(1))
    else storage.files.get(hash)[0]^=1
    const offline=await mount(storage)
    await assert.rejects(offline.bank.select(1),/offline cache miss/)
    assert.equal(offline.bank.stats().invalid,fault==='same length'?1:0)
    assert.equal(offline.bank.stats().current,0)
    assert.equal(offline.bank.stats().requests,0)
    await offline.close()
    const retry=await mount(storage,read)
    assert(await retry.bank.select(1))
    assert.equal(calls,3)
    assert.equal(retry.bank.stats().hits,1)
    assert.equal(await retry.host.usage(),97200)
    await retry.close()
  }
})

test('unlisted and malformed requests cannot read, write or remove old host files',async()=>{
  const storage=directory(),{hostCache,close}=await mount(storage)
  const store=hostCache.store
  assert(await store.put(hash,data))
  await assert.rejects(store.get('0'.repeat(64),1),/failed/)
  await assert.rejects(store.put(hash,data.subarray(1)),/failed/)
  await assert.rejects(store.put(hash,new Uint8Array(data.length)),/failed/)
  assert.deepEqual(Buffer.from(await store.get(hash,data.length)),data)
  assert.equal(storage.files.size,1)
  assert.throws(()=>decodeBody(encodeBody(data),data.length+1))
  await close()
})

test('disarm unanswered host messages on pressure, ignore unrelated events and degrade on denial',async()=>{
  const bridge=inkCache()
  const page={postMessage(){}}
  bridge.receive(page,{origin:'other',data:{op:'bind',session:'example'}})
  assert.equal(bridge.store,null)
  bridge.receive(page,{origin:cacheChannel,data:{op:'bind',session:'example'}})
  const cache=bridge.store,pending=cache.get(hash,data.length)
  assert.equal(cache.stats().pending,1)
  cache.pressure()
  await assert.rejects(pending,/failed/)
  assert.equal(cache.stats().pending,0)
  bridge.dispose()
  assert.equal(bridge.store,null)
  const storage={getDirectory(){throw Error('denied')}}
  assert.equal(await connectActionCache({},manifest,{storage}),null)
  const source=actionSource({storage,hostCache:inkCache()})
  assert(await source.assets.store.put(hash,data))
  assert.equal(source.stats().mode,'memory')
  await source.pressure()
  assert.equal(source.stats().cacheBytes,0)
  await source.dispose()
})

test('a deferred local module cannot start a load after pressure or page teardown',async()=>{
  for(const reason of ['pressure','dispose']){
    let opens=0
    const gate=Promise.withResolvers()
    const controls=actionControls({setData(){}},null,manifest,{},assert.fail,{},()=>gate.promise)
    controls.key({code:'ArrowDown'})
    controls[reason]()
    gate.resolve({actionBank(){opens++;throw Error('late load')}})
    await tick()
    assert.equal(opens,0)
    controls.dispose()
  }
})
