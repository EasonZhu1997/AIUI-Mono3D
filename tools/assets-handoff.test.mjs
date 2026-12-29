import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import test from 'node:test'
import {setImmediate as tick} from 'node:timers/promises'
import {AssetLoader,AssetSlot} from '../lib/assets.js'
import {opfsStore,sha256,webReader} from '../lib/asset-io.js'
import {assetFixture,assetVolume} from './assets-handoff-fixture.mjs'

const f=assetFixture(),{manifest,version,key,old,other,shared,size,first,next,read}=f
const aborted={name:'AbortError'}
const offline={offline:true}
function open(options={}){
  return new AssetLoader(manifest,{version,read,store:null,concurrency:1,retries:0,
    maxBytes:first.length,maxChunkBytes:size,shareVerified:true,...options})
}
function idle(loader){
  const state=loader.resourceStats()
  for(const k of ['active','jobs','loads','queued','bytes'])assert.equal(state[k],0,k)
  assert(state.peak<=state.limit)
  assert(loader.stats.peakActive<=loader.concurrency)
}
function clean(...signals){
  for(const signal of signals)assert.equal(getEventListeners(signal,'abort').length,0)
}

test('OPFS reuses checked commits and concurrent snapshots only, retaining both whole checks',async()=>{
  assert.throws(()=>open({shareVerified:1}),TypeError)
  const disk=assetVolume(),checks=[]
  const digest=data=>{checks.push(data.length);return sha256(data)}
  const store=opfsStore(disk.storage,{digest,maxBytes:first.length})
  const writer=open({store,digest})
  assert.deepEqual(await writer.load('first'),first)
  assert.equal(writer.stats.writes,2)
  assert.deepEqual([disk.counters.writes,disk.counters.reads,checks.length],[2,2,7])
  assert.equal(await store.usage(),first.length)
  await writer.dispose()
  await store.dispose()

  // Fresh handles over the old directory, no prebuilt index or transport.
  const cache=opfsStore(disk.storage,{digest})
  const pair=[1,2].map(()=>open({store:cache,digest,read:assert.fail}))
  checks.length=0
  const [a,b]=await Promise.all(pair.map(io=>io.load('first',offline)))
  a.fill(0)
  assert.deepEqual(b,first)
  assert.deepEqual(checks,[size,size,first.length,first.length])
  assert.equal(disk.counters.reads,4)
  assert.equal(cache.resourceStats().peak,size)
  for(const io of pair){
    assert.deepEqual([io.stats.requests,io.stats.hits,io.stats.writes],[0,2,0])
    idle(io)
  }
  checks.length=0
  assert.deepEqual(await pair[0].load('first',offline),first)
  assert.deepEqual(checks,[size,size,first.length])
  assert.equal(disk.counters.reads,6)
  await cache.dispose()
})

test('a different digest, copied properties or a replaced method cannot attest to a range',async()=>{
  const disk=assetVolume()
  disk.files.set(key,shared)
  const store=opfsStore(disk.storage)
  const changed=open({store,digest:()=> '0'.repeat(64)})
  await assert.rejects(changed.load('only',{...offline,length:2}),/offline/)
  const fake=()=>new Uint8Array(size)
  for(const candidate of [{...store,get:fake},store]){
    const io=open({store:candidate})
    candidate.get=fake
    await assert.rejects(io.load('only',{...offline,length:2}),/offline/)
    assert.equal(io.stats.invalid,1)
    idle(io)
  }
  await store.dispose()
})

test('a conflicting length pin cannot join or evict a live snapshot of another length',async()=>{
  const disk=assetVolume(),gate=Promise.withResolvers(),started=Promise.withResolvers()
  disk.files.set(key,shared)
  disk.onRead=()=>{started.resolve();return gate.promise}
  const store=opfsStore(disk.storage),left=open({store}),right=open({store})
  const original=left.load('only',offline)
  await started.promise
  const wrong={sha256:key,bytes:size-1}
  const invalid=new AssetLoader({version,format:1,assets:[{id:'bad',...wrong,chunks:[wrong]}]},
    {version,store,shareVerified:true})
  await assert.rejects(invalid.load('bad',offline),/offline/)
  const peer=right.load('only',offline)
  assert.equal(store.resourceStats().active,1)
  gate.resolve(shared.slice().buffer)
  assert.deepEqual(await Promise.all([original,peer]),[shared,shared])
  assert.equal(disk.counters.reads,1)
  await store.dispose()
})

for(const stage of ['open','read','digest']){
  test('one departing loader leaves the other OPFS '+stage+' owner intact',async()=>{
    const disk=assetVolume(),gate=Promise.withResolvers(),started=Promise.withResolvers()
    const stall=()=>{started.resolve();return gate.promise}
    disk.files.set(key,shared)
    if(stage==='open')disk.onOpen=stall
    if(stage==='read')disk.onRead=stall
    let count=0
    const digest=data=>stage==='digest'&&!count++?stall():sha256(data)
    const store=opfsStore(disk.storage,{digest})
    const left=open({store,digest}),right=open({store,digest})
    const canceled=assert.rejects(left.load('only',offline),aborted)
    await started.promise
    const pending=right.load('only',offline)
    assert.equal(store.resourceStats().active,1)
    assert.equal(store.resourceStats().bytes,size)
    await left.dispose()
    await canceled
    idle(left)
    assert.equal(store.resourceStats().bytes,size)
    if(stage==='open')gate.resolve(disk.top)
    else gate.resolve(stage==='read'?shared.slice().buffer:key)
    assert.deepEqual(await pending,shared)
    assert.equal(disk.counters.opens,1)
    assert.equal(disk.counters.reads,1)
    assert.equal(store.resourceStats().bytes,0)
    assert.equal(store.resourceStats().active,0)
    idle(right)
    await store.dispose()
  })
}

test('the first key to leave does not own the cold directory open for a different key',async()=>{
  const disk=assetVolume(),gate=Promise.withResolvers()
  disk.onOpen=()=>gate.promise
  disk.files.set(other,read({sha256:other}))
  const store=opfsStore(disk.storage)
  const left=open({store}),right=open({store})
  const stale=assert.rejects(left.load('only',offline),aborted)
  const pending=right.load('other',offline)
  await left.pressure()
  await stale
  assert.equal(store.resourceStats().bytes,size)
  assert.equal(disk.counters.opens,1)
  gate.resolve(disk.top)
  assert.deepEqual(await pending,disk.files.get(other))
  assert.equal(disk.counters.reads,1)
  idle(left);idle(right)
  await store.dispose()
})

for(const stage of ['open','read','digest']){
  test('last subscriber detaches a stalled '+stage+' and allows an immediate same-key retry',async()=>{
    const disk=assetVolume(),gate=Promise.withResolvers(),started=Promise.withResolvers()
    disk.files.set(key,shared)
    let pending=true
    const stall=()=>{pending=false;started.resolve();return gate.promise}
    if(stage==='open')disk.onOpen=()=>pending?stall():undefined
    if(stage==='read')disk.onRead=()=>pending?stall():undefined
    const digest=data=>stage==='digest'&&pending?stall():sha256(data)
    const store=opfsStore(disk.storage,{digest})
    const io=open({store,digest}),controller=new AbortController()
    const stale=assert.rejects(io.load('only',{...offline,signal:controller.signal}),aborted)
    await started.promise
    controller.abort()
    assert.equal(store.resourceStats().bytes,0)
    assert.equal(store.resourceStats().active,0)
    const retry=io.load('only',offline)
    await stale
    assert.deepEqual(await retry,shared)
    const stats={...io.stats}
    gate.reject(Error('late host error'))
    await tick()
    assert.deepEqual(io.stats,stats)
    clean(controller.signal)
    idle(io)
    await store.dispose()
  })
}

test('failed verification is not cached and a same-length defect repairs only its key',async()=>{
  const disk=assetVolume(),store=opfsStore(disk.storage)
  const calls=[],io=open({store,read:p=>{calls.push(p.sha256);return read(p)}})
  assert.deepEqual(await io.load('first'),first)
  calls.length=0
  disk.files.get(key)[3]^=1
  await assert.rejects(io.load('first',offline),/offline/)
  assert.deepEqual(calls,[])
  assert.deepEqual(await io.load('first'),first)
  assert.deepEqual(calls,[key])
  assert.equal(io.stats.invalid,2)
  assert.equal(disk.counters.commits,3)
  assert.deepEqual(await io.load('first',offline),first)
  assert.deepEqual(calls,[key])
  await store.dispose()
})

test('an offline peer sharing a bad snapshot cannot join its online repair',async()=>{
  const disk=assetVolume(),gate=Promise.withResolvers(),started=Promise.withResolvers()
  disk.files.set(key,new Uint8Array(size))
  const store=opfsStore(disk.storage)
  const io=open({store,concurrency:2,read(){started.resolve();return gate.promise}})
  const online=io.load('only')
  const miss=assert.rejects(io.load('only',offline),/offline/)
  await started.promise
  await miss
  assert.equal(disk.counters.reads,1)
  assert.equal(io.stats.requests,1)
  gate.resolve(shared)
  assert.deepEqual(await online,shared)
  assert.equal(io.stats.writes,1)
  assert.deepEqual(await io.load('only',offline),shared)
  assert.equal(io.stats.requests,1)
  idle(io)
  await store.dispose()
})

test('the OPFS commit still authenticates an equally long write before reporting it saved',async()=>{
  const disk=assetVolume(),store=opfsStore(disk.storage)
  disk.onClose=(_,bytes)=>{bytes[0]^=1}
  const io=open({store})
  assert.deepEqual(await io.load('only'),shared)
  assert.deepEqual([io.stats.writes,io.stats.storageErrors],[0,1])
  await assert.rejects(io.load('only',offline),/offline/)
  disk.onClose=null
  assert.deepEqual(await io.load('only'),shared)
  assert.deepEqual([io.stats.writes,io.stats.requests],[1,2])
  assert.deepEqual(await io.load('only',offline),shared)
  idle(io)
  await store.dispose()
})

test('removal retires an old snapshot for new readers even while its digest is pending',async()=>{
  const disk=assetVolume(),gate=Promise.withResolvers(),started=Promise.withResolvers()
  disk.files.set(key,shared)
  let hold=true
  const digest=data=>{
    if(!hold)return sha256(data)
    hold=false;started.resolve();return gate.promise
  }
  const store=opfsStore(disk.storage,{digest})
  const left=open({store,digest}),right=open({store,digest})
  const original=left.load('only',offline)
  await started.promise
  await store.remove(key)
  await assert.rejects(right.load('only',offline),/offline/)
  gate.resolve(key)
  assert.deepEqual(await original,shared)
  assert.deepEqual(await right.load('only'),shared)
  assert.equal(disk.counters.commits,1)
  await store.dispose()
})

test('a chunk larger than the entire cache never starts a cold scan on first use',async()=>{
  const disk=assetVolume()
  const dir=disk.dir
  const keys=dir.keys
  let scans=0
  dir.keys=()=>{scans++;return keys()}
  disk.files.set(other,read({sha256:other}))
  const store=opfsStore(disk.storage,{maxBytes:size-1})
  const io=open({store})
  assert.deepEqual(await io.load('only'),shared)
  assert.equal(scans,0)
  assert.equal(io.stats.skipped,1)
  assert.equal(io.stats.writes,0)
  assert.equal(await store.usage(),size)
  assert.equal(scans,1)
  assert.deepEqual(await io.load('other',offline),disk.files.get(other))
  await store.dispose()
})

for(const stage of ['request','verify','commit','snapshot']){
  test('the replacement takes the common '+stage+' under one permit and one assembly',async()=>{
    const gate=Promise.withResolvers(),started=Promise.withResolvers(),calls=[],writes=[],progress=[]
    const slot=new AssetSlot('prior'),disk=assetVolume()
    const stall=()=>{started.resolve();return gate.promise}
    const digest=bytes=>stage==='verify'&&bytes[0]===shared[0]&&bytes.length===size?stall():sha256(bytes)
    const warm=stage==='snapshot'
    if(warm){
      disk.files.set(key,shared)
      disk.files.set(other,read({sha256:other}))
      disk.onRead=name=>name===key?stall():undefined
    }
    const store=warm?opfsStore(disk.storage,{digest}):{
      get:name=>disk.files.get(name),
      async put(name,bytes){
        writes.push(name)
        if(stage==='commit'&&name===key)await stall()
        disk.files.set(name,bytes.slice())
      }
    }
    const io=open({store,digest,read:p=>{
      calls.push(p)
      return stage==='request'&&p.sha256===key?stall():read(p)
    }})
    const stale=assert.rejects(slot.select(io,'first',{offline:warm,onProgress:assert.fail}),aborted)
    await started.promise
    // The transferred chunk occurs last in this asset.
    const ready=slot.select(io,'reverse',{offline:warm,onProgress:p=>progress.push(p.loaded)})
    await stale
    assert.equal(slot.current,'prior')
    assert.equal(io.resourceStats().bytes,first.length)
    assert.equal(io.stats.shared,1)
    if(!warm)assert(!calls[0].signal.aborted)
    gate.resolve(warm?shared.slice().buffer:stage==='verify'?key:shared.slice())
    assert.deepEqual(await ready,new Uint8Array([...read({sha256:other}),...shared]))
    assert.deepEqual(progress,[size,2*size])
    assert.equal(slot.generation,1)
    assert.deepEqual(calls.map(p=>p.sha256),warm?[]:[key,other])
    assert.deepEqual(writes,warm?[]:[key,other])
    assert.equal(io.stats.writes,writes.length)
    if(warm)assert.equal(disk.counters.reads,2)
    assert.equal(io.stats.peakBytes,first.length)
    clean(...calls.map(p=>p.signal))
    idle(io)
    await store.dispose?.()
  })
}

test('same-key handoffs discard stale subscribers and explicit cancellation starts a new flight',async()=>{
  const gate=Promise.withResolvers(),signals=[],stale=[],slot=new AssetSlot('prior')
  const io=open({maxBytes:size,read:p=>{
    signals.push(p.signal)
    return signals.length===1?gate.promise:read(p)
  }})
  for(let n=0;n<256;n++){
    stale.push(assert.rejects(slot.select(io,'only'),aborted))
    assert.equal(io.jobs.get(key).waiters.size,1)
    assert.equal(io.resourceStats().bytes,size)
  }
  assert.equal(signals.length,1)
  assert(!signals[0].aborted)
  slot.cancel()
  assert(signals[0].aborted)
  const next=slot.select(io,'only')
  await Promise.all(stale)
  assert.deepEqual(await next,shared)
  assert.equal(signals.length,2)
  const stats={...io.stats}
  gate.reject(Error('obsolete transport'))
  await tick()
  assert.deepEqual(io.stats,stats)
  assert.equal(slot.generation,1)
  clean(...signals)
  idle(io)
})

test('a peer joins a later common chunk before the only permit moves to unrelated I/O',async()=>{
  for(const shareVerified of [false,true]){
    const calls=[],gate=Promise.withResolvers()
    const io=open({shareVerified,maxBytes:3*size,read:p=>{
      calls.push(p.sha256)
      return calls.length===1?gate.promise:read(p)
    }})
    const one=io.load('only'),two=io.load('reverse')
    gate.resolve(shared)
    const [left,right]=await Promise.all([one,two])
    left.fill(0)
    assert.deepEqual(right,new Uint8Array([...read({sha256:other}),...shared]))
    assert.deepEqual(calls,shareVerified?[key,other]:[key,other,key])
    assert.equal(io.stats.peakBytes,3*size)
    assert.equal(io.stats.shared,Number(shareVerified))
    idle(io)
  }
})

for(const reason of ['offline','version','budget','range','loader']){
  test('an ineligible '+reason+' replacement cannot strand or borrow the original request',async()=>{
    const gate=Promise.withResolvers(),slot=new AssetSlot('prior')
    let previous
    const io=open({maxBytes:size,read:p=>{
      if(p.sha256===key){previous=p.signal;return gate.promise}
      return read(p)
    }})
    const stale=assert.rejects(slot.select(io,'only'),aborted)
    const target=reason==='loader'?open():io
    const options={offline,version:{version:'old'},budget:{},range:{offset:size},loader:{}}[reason]
    const result=slot.select(target,reason==='loader'?'only':'next',
      reason==='offline'?{...offline,length:size}:options)
    assert(previous.aborted)
    await stale
    if(reason==='range')assert.deepEqual(await result,read({sha256:other}))
    else if(reason==='loader')assert.deepEqual(await result,shared)
    else await assert.rejects(result,new RegExp(reason))
    assert.equal(io.stats.shared,0)
    gate.resolve(shared)
    await tick()
    idle(io);idle(target)
  })
}

test('an abort callback may supersede the incoming owner while another chunk is offered',async()=>{
  const slot=new AssetSlot('prior'),gate=Promise.withResolvers(),signals=[]
  let inside
  const io=open({concurrency:2,read:p=>{
    signals.push(p.signal)
    if(p.sha256===old)p.signal.addEventListener('abort',()=>{
      inside=slot.select(io,'other')
    },{once:true})
    return p.sha256===other?read(p):gate.promise
  }})
  const first=assert.rejects(slot.select(io,'first'),aborted)
  const outside=assert.rejects(slot.select(io,'next'),aborted)
  await Promise.all([first,outside])
  assert.deepEqual(await inside,read({sha256:other}))
  assert(signals[0].aborted&&signals[1].aborted)
  assert.equal(slot.generation,1)
  assert.equal(io.stats.requests,3)
  gate.reject(Error('stale reads'))
  await tick()
  clean(...signals)
  idle(io)
})

test('a mutation during a failed write cannot change an authenticated range',async()=>{
  const slot=new AssetSlot(null),gate=Promise.withResolvers(),started=Promise.withResolvers()
  let copy,discarded=0
  const store={
    get:()=>copy,
    async put(hash,bytes){
      started.resolve()
      await gate.promise
      bytes.fill(0)
      copy=bytes
    },
    removeInvalid(){discarded++;copy=null}
  }
  const io=open({store})
  const stale=assert.rejects(slot.select(io,'first'),aborted)
  await started.promise
  const current=slot.select(io,'next',{offset:1,length:4})
  gate.resolve()
  await stale
  assert.deepEqual(await current,shared.slice(1,5))
  assert.deepEqual([io.stats.requests,io.stats.writes,io.stats.storageErrors,discarded],[1,0,1,1])
  await assert.rejects(io.load('only',offline),/offline/)
  idle(io)
})

test('a reader retaining its source cannot change the bytes written after a delayed digest',async()=>{
  const source=shared.slice(),gate=Promise.withResolvers(),started=Promise.withResolvers()
  let saved,first=true
  const io=open({read:()=>source,store:{
    get:()=>saved,put(hash,bytes){saved=bytes.slice()}
  },async digest(bytes){
    const hash=await sha256(bytes)
    if(first){first=false;started.resolve();await gate.promise}
    return hash
  }})
  const result=io.load('only',{length:3})
  await started.promise
  source.fill(0)
  gate.resolve()
  assert.deepEqual(await result,shared.slice(0,3))
  assert.deepEqual(saved,shared)
  assert.deepEqual(await io.load('only',offline),shared)
  assert.deepEqual([io.stats.requests,io.stats.writes,io.stats.storageErrors],[1,1,0])
  idle(io)
})

test('a stalled opaque readback cannot capture a replacement or delete its later copy',async()=>{
  let gets=0
  const gate=Promise.withResolvers(),started=Promise.withResolvers(),slot=new AssetSlot(null)
  const io=open({store:{
    get(){
      if(++gets===2){started.resolve();return gate.promise}
      return gets<4?null:shared
    },put:()=>true,remove:assert.fail
  }})
  const stale=assert.rejects(slot.select(io,'only'),aborted)
  await started.promise
  assert.deepEqual(await slot.select(io,'only'),shared)
  await stale
  gate.resolve(new Uint8Array(size))
  await tick()
  assert.deepEqual([io.stats.writes,io.stats.storageErrors],[1,0])
  idle(io)
})

test('a lost write acknowledgement can be abandoned and the original key rechecked',async()=>{
  let copy,writes=0
  const slot=new AssetSlot(null),gate=Promise.withResolvers(),started=Promise.withResolvers()
  const io=open({store:{
    get:()=>copy,
    put(hash,bytes){writes++;copy=bytes.slice();started.resolve();return gate.promise}
  }})
  const stale=assert.rejects(slot.select(io,'only'),aborted)
  await started.promise
  slot.cancel()
  const visible=await slot.select(io,'only')
  await stale
  assert.deepEqual(visible,shared)
  gate.reject(Error('late receipt failure'))
  await tick()
  assert.deepEqual([io.stats.requests,writes,io.stats.hits,io.stats.writes,io.stats.storageErrors],
    [1,1,1,0,0])
  assert.equal(slot.generation,1)
  idle(io)
})

test('disposal inside abort retires an offered job before a new selection can claim it',async()=>{
  const gate=Promise.withResolvers(),slot=new AssetSlot('prior'),signals=[]
  let closed
  const io=open({concurrency:2,read:p=>{
    signals.push(p.signal)
    if(p.sha256===old)p.signal.addEventListener('abort',()=>{closed=io.dispose()},{once:true})
    return gate.promise
  }})
  const stale=assert.rejects(slot.select(io,'first'),aborted)
  await assert.rejects(slot.select(io,'next'),/disposed/)
  await stale
  await closed
  assert(io.disposed)
  assert(signals.every(s=>s.aborted))
  assert.equal(slot.current,'prior')
  gate.reject(Error('late'))
  await tick()
  idle(io)
  clean(...signals)
})

test('handoff retains the original transport deadline and a new attempt can recover',{timeout:2000},async()=>{
  const gate=Promise.withResolvers(),slot=new AssetSlot('prior')
  let starts=0,aborts=0,cancels=0
  const network=webReader('fixture',{timeout:25,fetch(path,{signal}){
    if(++starts>1)return {status:200,arrayBuffer:()=>shared.buffer}
    signal.addEventListener('abort',()=>aborts++,{once:true})
    return gate.promise
  }})
  const io=open({read:network})
  const stale=assert.rejects(slot.select(io,'only'),aborted)
  await assert.rejects(slot.select(io,'only'),{name:'TimeoutError'})
  await stale
  assert.deepEqual([starts,aborts,network.stats().active],[1,1,0])
  assert.equal(slot.current,'prior')
  assert.deepEqual(await slot.select(io,'only'),shared)
  gate.resolve({status:200,body:{cancel(){cancels++}}})
  await tick()
  assert.equal(cancels,1)
  assert.equal(slot.generation,1)
  idle(io)
})
