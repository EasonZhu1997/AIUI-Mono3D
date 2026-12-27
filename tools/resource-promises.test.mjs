import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {getEventListeners} from 'node:events'
import {setImmediate as tick} from 'node:timers/promises'
import {buildAssets} from './assets.mjs'
import {AssetLoader,AssetSlot} from '../lib/assets.js'
import {memoryStore,opfsStore,sha256,webReader} from '../lib/asset-io.js'

const a=Uint8Array.of(1,2,3),b=Uint8Array.of(4,5,6),version='promises'
const {manifest,chunks}=buildAssets({version,assets:{a,b,both:[a,b]}})
const [first,second]=manifest.assets.map(asset=>asset.sha256)
const cancelled={name:'AbortError'}
const read=part=>chunks.get(part.sha256)
function released(loader){
  assert.deepEqual([loader.active,loader.reserved,loader.loads.size,loader.jobs.size,loader.queue.length],[0,0,0,0,0])
}

test('WebCrypto digests retain every leading zero including on offset views',async()=>{
  const bytes=Uint8Array.from({length:259},(_,i)=>i)
  for(let n=0;n<=256;n++){
    const view=bytes.subarray(3,3+n)
    assert.equal(await sha256(view),createHash('sha256').update(view).digest('hex'))
  }
})

test('last subscriber releases one permit, late failure cannot evict a same-key replacement',{timeout:2000},async()=>{
  const old=Promise.withResolvers(),start=Promise.withResolvers(),next=Promise.withResolvers()
  const running=Promise.withResolvers()
  const loader=new AssetLoader(manifest,{version,concurrency:1,retries:0,read:part=>{
    if(loader.stats.requests===1){start.resolve(part.signal);return old.promise}
    if(loader.stats.requests===2){running.resolve(part.signal);return next.promise}
    return read(part)
  }})
  const x=new AbortController(),y=new AbortController(),z=new AbortController()
  const one=assert.rejects(loader.load('a',{signal:x.signal}),cancelled)
  const two=assert.rejects(loader.load('a',{signal:y.signal}),cancelled)
  const queued=assert.rejects(loader.load('b',{signal:z.signal}),cancelled)
  const signal=await start.promise
  x.abort()
  z.abort()
  assert(!signal.aborted)
  y.abort()
  assert(signal.aborted)
  const replacement=loader.load('a'),other=loader.load('b')
  const active=await running.promise
  await Promise.all([one,two,queued])
  old.reject(Error('ignored by the cancelled host'))
  await tick()
  assert(!active.aborted)
  assert.deepEqual([loader.active,loader.jobs.size,loader.queue.length,loader.stats.requests],[1,2,1,2])
  const peer=loader.load('a')
  next.resolve(a)
  assert.deepEqual(await Promise.all([replacement,peer,other]),[a,a,b])
  assert.deepEqual([loader.stats.requests,loader.stats.shared,loader.stats.writes],[3,2,2])
  for(const {signal} of [x,y,z])assert.equal(getEventListeners(signal,'abort').length,0)
  released(loader)
})

test('pressure during the final digest and cancellation during prepare cannot publish late',{timeout:2000},async()=>{
  const started=Promise.withResolvers(),hash=Promise.withResolvers()
  const loader=new AssetLoader(manifest,{version,read,digest:bytes=>{
    if(bytes.length===6){started.resolve();return hash.promise}
    return sha256(bytes)
  }})
  const slot=new AssetSlot('builtin'),external=new AbortController()
  const pending=assert.rejects(slot.select(loader,'both',{signal:external.signal}),cancelled)
  await started.promise
  assert.equal(loader.stats.writes,2)
  await loader.pressure()
  await pending
  assert.equal(await loader.store.usage(),0)
  assert.equal(getEventListeners(external.signal,'abort').length,0)
  const late=Promise.withResolvers()
  const stale=slot.select(loader,'a',{signal:external.signal,prepare(){
    external.abort()
    return late.promise
  }})
  await assert.rejects(stale,cancelled)
  hash.reject(Error('late digest'))
  late.reject(Error('late decoder'))
  await tick()
  assert.equal(slot.current,'builtin')
  assert.equal(slot.generation,0)
  assert.deepEqual(await slot.select(loader,'a',{offline:true}),a)
  assert.equal(slot.generation,1)
  released(loader)
})

test('RAM mutations and usage remain serialized across budget rejection and pressure',async()=>{
  const store=memoryStore({maxBytes:3})
  const results=await Promise.all([store.put(first,a),store.put(second,b),store.usage(),
    store.remove(first),store.usage(),store.put(second,b),store.pressure(),store.usage(),store.put(first,a)])
  assert.deepEqual(results,[true,false,3,undefined,0,true,undefined,0,true])
  assert.deepEqual(store.stats(),{bytes:3,peak:3})
  assert.deepEqual(store.get(first,3),a)
  assert.equal(store.get(second,3),null)
})

test('OPFS shares directory retry and waits for close, verification and removal before accounting',{timeout:2000},async()=>{
  const closing=Promise.withResolvers(),commit=Promise.withResolvers()
  const removing=Promise.withResolvers(),drop=Promise.withResolvers()
  let opens=0,data=null,verified=false
  const directory={
    keys:()=>[].values(),
    getFileHandle(key,{create}){
      assert.equal(key,first)
      if(!data&&!create)throw Object.assign(Error('missing'),{name:'NotFoundError'})
      return {
        getFile:()=>({size:data.length,arrayBuffer(){verified=true;return data.buffer}}),
        createWritable:()=>({write:bytes=>assert.deepEqual(bytes,a),async close(){
          closing.resolve()
          await commit.promise
          data=a
        }})
      }
    },
    async removeEntry(){assert(verified);removing.resolve();await drop.promise;data=null}
  }
  const store=opfsStore({getDirectory(){
    if(++opens===1)throw Error('temporary denial')
    return {getDirectoryHandle:()=>directory}
  }})
  await Promise.all([assert.rejects(store.get(first,3),/denial/),assert.rejects(store.get(first,3),/denial/)])
  assert.equal(opens,1)
  const seen=[]
  const tasks=[store.put(first,a),store.usage(),store.remove(first),store.usage()].map(p=>p.then(v=>seen.push(v)))
  await closing.promise
  await tick()
  assert.deepEqual(seen,[])
  commit.resolve()
  await removing.promise
  assert.deepEqual(seen,[true,3])
  drop.resolve()
  await Promise.all(tasks)
  assert.deepEqual(seen,[true,3,undefined,0])
  assert.equal(opens,2)
})

test('a deadline includes transport verification and cannot commit a late digest',{timeout:2000},async()=>{
  const late=Promise.withResolvers()
  let checks=0
  const fetch=async()=>({status:200,arrayBuffer:async()=>a.buffer})
  const loader=new AssetLoader(manifest,{version,retries:0,
    read:webReader('local',{timeout:20,fetch,digest(){checks++;return late.promise}})})
  await assert.rejects(loader.load('a'),{name:'TimeoutError'})
  late.resolve(first)
  await tick()
  assert.equal(checks,1)
  assert.equal(loader.stats.writes,0)
  assert.equal(await loader.store.usage(),0)
  released(loader)
})
