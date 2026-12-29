import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:http'
import test from 'node:test'
import {setImmediate as tick} from 'node:timers/promises'
import {AssetLoader,AssetSlot} from '../lib/assets.js'
import {inkReader,opfsStore,webReader} from '../lib/asset-io.js'
import {assetFixture,assetVolume} from './assets-handoff-fixture.mjs'

const f=assetFixture(16*1024)
const {version,manifest,key,old:middle,other:last,chunks,series,shared,next,size}=f
const offline={offline:true}
function open(store,read,options={}){
  return new AssetLoader(manifest,{version,store,read,concurrency:1,retries:0,maxChunkBytes:size,
    maxBytes:series.length,shareVerified:true,...options})
}

// Three distinct failures on the same logical chunk, via a real loopback
// HTTP connection. No browser cache or external services are involved.
async function endpoint(t,fault){
  const io={fault,calls:[]}
  const server=createServer((request,response)=>{
    const hash=request.url.slice(1,-4)
    io.calls.push(hash)
    response.setHeader('Connection','close')
    const data=chunks.get(hash)
    if(hash===middle){
      if(io.fault==='missing'){response.writeHead(404);response.end();return}
      if(io.fault==='corrupt'){const copy=Buffer.from(data);copy[0]^=1;response.end(copy);return}
      if(io.fault==='disconnect'){request.socket.destroy();return}
    }
    response.end(data)
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}))
  io.read=webReader('http://127.0.0.1:'+server.address().port,{timeout:2000,maxChunkBytes:size})
  return io
}

for(const fault of ['missing','corrupt','disconnect','write']){
  test('middle chunk '+fault+' preserves neighbours through offline selection and recovery',async t=>{
    const disk=assetVolume(),host=await endpoint(t,fault)
    if(fault==='write')disk.onClose=hash=>{if(hash===middle)throw Error('write blocked')}
    const store=opfsStore(disk.storage,{maxBytes:series.length})
    const loader=open(store,host.read),slot=new AssetSlot('prior')
    const failed=slot.select(loader,'series')
    if(fault==='write'){
      // A checked in-memory result is usable even if there is no durable copy.
      assert.deepEqual(await failed,series)
      assert.equal(store.resourceStats().lastError,'write blocked')
      assert.equal(loader.stats.storageErrors,1)
      assert.equal(slot.generation,1)
    }else{
      const expected={missing:{code:'ASSET_HTTP',status:404},corrupt:{code:'ASSET_DIGEST'},
        disconnect:{name:'TypeError'}}[fault]
      await assert.rejects(failed,expected)
      assert.equal(loader.stats.invalid,Number(fault==='corrupt'))
      assert.equal(loader.stats.storageErrors,0)
      assert.equal(slot.current,'prior')
      assert.equal(slot.generation,0)
    }
    assert.deepEqual(host.calls,[key,middle,last])
    assert.equal(loader.stats.writes,2)
    assert.equal(disk.counters.commits,2)
    assert(!disk.files.has(middle))
    const neighbours=[disk.files.get(key),disk.files.get(last)]
    const visible=await slot.select(loader,'next',offline)
    assert.deepEqual(visible,next)
    await assert.rejects(slot.select(loader,'series',offline),/offline cache miss/)
    assert.equal(slot.current,visible)
    assert.deepEqual(host.calls,[key,middle,last])

    disk.onClose=null
    host.fault=null
    assert.deepEqual(await slot.select(loader,'series'),series)
    assert.deepEqual(host.calls,[key,middle,last,middle])
    assert.equal(disk.files.get(key),neighbours[0])
    assert.equal(disk.files.get(last),neighbours[1])
    assert.equal(loader.stats.writes,3)
    assert.equal(disk.counters.commits,3)
    assert.equal(await store.usage(),series.length)
    assert.equal(loader.resourceStats().peak,series.length)
    assert.equal(loader.resourceStats().bytes,0)
    slot.dispose()
    await loader.dispose()
    await store.dispose()
    host.read.dispose()
    const warm=opfsStore(disk.storage,{maxBytes:series.length})
    const reopened=open(warm,assert.fail)
    assert.deepEqual(await reopened.load('series',offline),series)
    assert.deepEqual([reopened.stats.hits,reopened.stats.requests,reopened.stats.writes],[3,0,0])
    await reopened.dispose()
    await warm.dispose()
  })
}

test('a superseded slow commit can finish on disk but cannot publish to the active selection',async()=>{
  const disk=assetVolume(),gate=Promise.withResolvers(),started=Promise.withResolvers()
  const calls=[],progress=[],slot=new AssetSlot(null)
  disk.onClose=hash=>{if(hash===middle){started.resolve();return gate.promise}}
  const store=opfsStore(disk.storage,{maxBytes:series.length})
  const loader=open(store,p=>{calls.push(p.sha256);return f.read(p)})
  const stale=assert.rejects(slot.select(loader,'series',{onProgress:p=>progress.push(p.loaded)}),
    {name:'AbortError'})
  await started.promise
  const visible=await slot.select(loader,'only',offline)
  await stale
  assert.deepEqual(visible,shared)
  assert.equal(disk.counters.commits,1)
  const stats={...loader.stats}
  gate.resolve()
  assert.equal(await store.usage(),2*size)
  assert.equal(disk.counters.commits,2)
  assert.deepEqual(progress,[size])
  assert.equal(slot.current,visible)
  assert.equal(slot.generation,1)
  assert.deepEqual(loader.stats,stats)
  assert.equal(loader.stats.writes,1)
  assert.deepEqual(await slot.select(loader,'series'),series)
  assert.deepEqual(calls,[key,middle,last])
  await loader.dispose()
  await store.dispose()
})

test('a timed-out middle response cannot write, advance progress or replace a newer selection',async()=>{
  const late=Promise.withResolvers(),slot=new AssetSlot(null),calls=[],progress=[]
  let online=false,cancelled=0
  const transport=webReader('fixture',{timeout:40,fetch:path=>{
    const hash=path.slice(-68,-4)
    calls.push(hash)
    if(hash===middle&&!online)return late.promise
    return {status:200,arrayBuffer:()=>Uint8Array.from(chunks.get(hash)).buffer}
  }})
  const loader=open(undefined,transport)
  await assert.rejects(slot.select(loader,'series',{onProgress:p=>progress.push(p.loaded)}),
    {name:'TimeoutError'})
  const visible=await slot.select(loader,'next',offline)
  const stats={...loader.stats}
  late.resolve({status:200,body:{cancel(){cancelled++}},arrayBuffer:assert.fail})
  await tick()
  assert.equal(cancelled,1)
  assert.equal(slot.current,visible)
  assert.equal(slot.generation,1)
  assert.deepEqual(progress,[size,2*size])
  assert.deepEqual(loader.stats,stats)
  assert.equal(await loader.store.usage(),2*size)
  online=true
  assert.deepEqual(await slot.select(loader,'series'),series)
  assert.deepEqual(calls,[key,middle,last,middle])
  await loader.dispose()
  transport.dispose()
})

test('Ink distinguishes a missing file, a failed request and a wrong digest',async()=>{
  const part=manifest.assets.find(a=>a.id==='only').chunks[0]
  const cases=[
    [o=>o.success({statusCode:404}),{code:'ASSET_HTTP',status:404}],
    [o=>o.fail({}),{code:'ASSET_NETWORK'}],
    [o=>o.success({statusCode:200,data:new ArrayBuffer(size)}),{code:'ASSET_DIGEST'}]
  ]
  for(const [request,expected] of cases){
    const read=inkReader('fixture',{request})
    await assert.rejects(read(part),expected)
    assert.equal(read.stats().bytes,0)
    read.dispose()
  }
})
