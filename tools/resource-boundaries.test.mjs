import test from 'node:test'
import assert from 'node:assert/strict'
import {buildAssets} from './assets.mjs'
import {AssetLoader,AssetSlot} from '../lib/assets.js'
import {inkReader,webReader,opfsStore,sha256} from '../lib/asset-io.js'
import {createShowcase} from '../lib/showcase.js'

const bytes=(...b)=>Uint8Array.of(...b)
const sample=bytes(1,2,3),version='resources-v1'
const {manifest,chunks}=buildAssets({version,assets:{a:sample,b:bytes(4,5,6)}})
const pin=manifest.assets[0].chunks[0]
const part={...pin,encoding:'identity'}
const cancelled={name:'AbortError'}
const fetchBytes=data=>async()=>({status:200,body:null,arrayBuffer:async()=>data.buffer})
const readers={
  buffered:data=>webReader('local',{fetch:fetchBytes(data)}),
  streamed:data=>webReader('local',{fetch:async()=>new Response(data)}),
  wx:data=>inkReader('local',{request({success}){success({statusCode:200,data:data.buffer})}})
}
for(const [path,make] of Object.entries(readers)){
  test(path+' rejects short, oversized and same-size damaged decoded bytes before publication',async()=>{
    assert.deepEqual(await make(sample)(part),sample)
    await assert.rejects(make(new Uint8Array(11))(part),/oversized chunk/)
    await assert.rejects(make(bytes(1,2))(part),/short chunk/)
    await assert.rejects(make(bytes())(part),/short chunk/)
    await assert.rejects(make(bytes(0,0,0))(part),/SHA-256/)
  })
}

test('no stream preflights identity only, validates the decoded length and rejects nonbinary replies',async()=>{
  let buffered=0
  const read=(headers,result,body)=>webReader('local',{fetch:async()=>({
    body,headers:new Headers(headers),status:200,arrayBuffer(){buffered++;return result}
  })})
  const oversized={'Content-Length':'1048576'}
  await assert.rejects(read(oversized,sample.buffer)(part),/oversized chunk/)
  assert.equal(buffered,0)
  for(const encoding of ['gzip','br']){
    assert.deepEqual(await read({...oversized,'Content-Encoding':encoding},sample.buffer)({...part,encoding}),sample)
    await assert.rejects(read({'Content-Length':'2'},new ArrayBuffer(9))({...part,encoding}),/oversized chunk/)
  }
  for(const result of [3,'aaa',null,[1,2,3],{byteLength:3},new Uint16Array(3)])
    await assert.rejects(read({},result)(part),/binary/)
  assert.deepEqual(await read({},sample.buffer,{getReader:false})(part),sample)
})

test('transport limits reject invalid descriptors before starting I/O',async()=>{
  let calls=0
  const read=webReader('local',{maxChunkBytes:3,fetch:()=>{calls++;return fetchBytes(sample)()}})
  for(const bytes of [0,-1,1.2,NaN,Infinity,4,Number.MAX_SAFE_INTEGER])
    await assert.rejects(read({...part,bytes}),RangeError)
  assert.equal(calls,0)
})

test('invalid stream values cancel and unlock once, even when cleanup fails',async()=>{
  for(const value of [new ArrayBuffer(3),new Uint16Array(3),null,{length:3,byteLength:3}]){
    let reads=0,cancels=0,unlocks=0
    const reader={read:()=>reads++?{done:true}:{done:false,value},
      cancel(){cancels++;throw Error('cancel failed')},releaseLock(){unlocks++;throw Error('unlock failed')}}
    const read=webReader('local',{fetch:async()=>({status:200,body:{getReader:()=>reader}})})
    await assert.rejects(read(part),/binary/)
    assert.deepEqual([cancels,unlocks],[1,1])
  }
})

test('deadlines settle stalled fetch, stalled arrayBuffer and stalled stream reads', {timeout:1500},async()=>{
  const stall=()=>new Promise(()=>{})
  let cancels=0,releases=0
  const reader={read:stall,cancel(){cancels++;return stall()},releaseLock(){releases++}}
  for(const fetch of [stall,async()=>({status:200,arrayBuffer:stall}),
    async()=>({status:200,body:{getReader:()=>reader}})]){
    await assert.rejects(webReader('local',{fetch,timeout:10})(part),/timeout/)
  }
  assert.deepEqual([cancels,releases],[1,1])
})

test('early abort performs no I/O and late data cannot win after cancellation',async()=>{
  const controller=new AbortController(),gate=Promise.withResolvers(),started=Promise.withResolvers()
  let calls=0
  const read=webReader('local',{fetch:async()=>{
    calls++
    return {status:200,arrayBuffer(){started.resolve();return gate.promise}}
  }})
  const pending=read({...part,signal:controller.signal})
  await started.promise
  controller.abort()
  gate.resolve(sample.buffer)
  await assert.rejects(pending,cancelled)
  await assert.rejects(read({...part,signal:controller.signal}),cancelled)
  assert.equal(calls,1)
})

test('showcase works without flush from the first show through pause, invalidate, resume and dispose',()=>{
  for(const paused of [false,true]){
    let raf=null,draws=0,depth=0
    const host={now:()=>0,requestAnimationFrame(cb){raf=cb;return 0},cancelAnimationFrame(){raf=null}}
    const screen=Object.seal({save(){depth++},restore(){depth--},clearRect(){},beginPath(){},setTransform(){},
      globalAlpha:1,globalCompositeOperation:'source-over'})
    const app=createShowcase(screen,ctx=>{assert.equal(ctx,screen);draws++},{host})
    app.setPaused(paused)
    app.show()
    app.setPaused(true)
    app.invalidate()
    assert.equal(draws,2)
    assert.equal(raf,null)
    app.setPaused(false)
    raf()
    assert.equal(app.stats().mode,'direct')
    assert.equal(draws,3)
    app.dispose()
    assert.equal(raf,null)
    assert.equal(depth,0)
  }
})

// Model a host that creates and truncates the final name in-place, with
// failures both before and after write(). No native transaction or move().
function volume(){
  const data=new Map(),removed=[]
  const state={data,removed,writers:0,aborts:0}
  const dir={
    keys:()=>data.keys(),
    removeEntry(name,opts){
      assert.deepEqual(opts,{recursive:false})
      if(state.noRemove)throw Error('remove failed')
      removed.push(name)
      data.delete(name)
    },
    getFileHandle(name,{create}){
      if(!data.has(name)){
        if(!create)throw Object.assign(Error('missing'),{name:'NotFoundError'})
        data.set(name,new Uint8Array(0))
      }
      return {
        getFile(){
          const copy=data.get(name).slice()
          return {size:copy.length,arrayBuffer(){
            if(state.fail==='read')throw Error('read failed')
            return copy.buffer
          }}
        },
        createWritable(){
          state.writers++
          data.set(name,new Uint8Array(0))
          if(state.fail==='open')throw Error('open failed')
          return {
            write(b){
              data.set(name,b.slice(0,1))
              if(state.fail==='write')throw Error('write failed')
              if(state.fail!=='short')data.set(name,new Uint8Array(b))
            },
            close(){
              if(state.fail==='close')throw Error('close failed')
              if(state.fail==='damage')data.get(name)[0]^=1
            },
            abort(){state.aborts++;throw Error('abort failed')}
          }
        }
      }
    }
  }
  state.open=()=>opfsStore({getDirectory:()=>({getDirectoryHandle:()=>dir})},{maxBytes:6})
  return state
}

test('OPFS cleans failed open, write, close and silent corruption without losing verified neighbours',async()=>{
  for(const fail of ['open','write','close','short','damage']){
    const v=volume(),store=v.open(),good=bytes(4,5,6),other=await sha256(good)
    await store.put(other,good)
    v.fail=fail
    await assert.rejects(store.put(pin.sha256,sample),/failed|mismatch/)
    assert(!v.data.has(pin.sha256))
    assert.deepEqual(await store.get(other,3),good)
    assert.equal(await store.usage(),3)
    assert.equal(await v.open().usage(),3)
    if(fail==='write'||fail==='close')assert.equal(v.aborts,1)
    v.fail=null
    assert.equal(await store.put(pin.sha256,sample),true)
    assert.equal(await store.usage(),6)
  }
})

test('OPFS preserves a previous good copy without opening a destructive writer',async()=>{
  const v=volume(),store=v.open()
  await store.put(pin.sha256,sample)
  v.fail='write'
  assert.equal(await store.put(pin.sha256,sample),true)
  await assert.rejects(store.put(pin.sha256,bytes(3,2,1)),/SHA-256/)
  assert.equal(v.writers,1)
  assert.deepEqual(v.data.get(pin.sha256),sample)
  assert.equal(await store.get(pin.sha256,1),null)
  assert.equal(await v.open().usage(),sample.length)
  v.fail='read'
  await assert.rejects(v.open().usage(),/read failed/)
  assert.deepEqual(v.data.get(pin.sha256),sample)
})

test('OPFS checks the current object even if it appeared after indexing',async()=>{
  const v=volume(),store=v.open()
  assert.equal(await store.usage(),0)
  v.data.set(pin.sha256,sample)
  v.fail='open'
  assert(await store.put(pin.sha256,sample))
  assert.equal(v.writers,0)
  assert.deepEqual(await store.get(pin.sha256,3),sample)
  assert.equal(await store.usage(),3)
})

test('OPFS rejects matching-length corruption offline and restores only the broken chunk on retry',async()=>{
  const v=volume(),store=v.open(),calls=[]
  const loader=new AssetLoader(manifest,{version,store,read:p=>{calls.push(p.sha256);return chunks.get(p.sha256)}})
  await loader.load('a')
  const slot=new AssetSlot(await loader.load('b'))
  v.data.set(pin.sha256,bytes(3,2,1))
  calls.length=0
  await assert.rejects(slot.select(loader,'a',{offline:true}),/offline/)
  assert.deepEqual(slot.current,bytes(4,5,6))
  assert.equal(loader.stats.invalid,1)
  assert.equal(calls.length,0)
  assert.deepEqual(await slot.select(loader,'a'),sample)
  assert.deepEqual(calls,[pin.sha256])
  const offline=new AssetLoader(manifest,{version,store:v.open(),read:assert.fail})
  for(const id of ['a','b'])await offline.load(id,{offline:true})
  assert.equal(offline.stats.hits,2)
  assert.equal(offline.stats.requests,0)
  assert.equal(await offline.store.usage(),6)
})

test('OPFS cold index verifies legacy names, releases torn bytes and ignores unrelated entries',async()=>{
  const v=volume()
  for(const [hash,data] of chunks)v.data.set(hash,new Uint8Array(data))
  const other=manifest.assets[1].sha256
  v.data.set(other,bytes(4))
  v.data.set('a'.repeat(64),bytes(3,2,1))
  v.data.set('b'.repeat(64),bytes())
  for(const name of ['settings',other+'.tmp','f'.repeat(63)])v.data.set(name,bytes(42))
  const store=v.open()
  assert.equal(await store.usage(),3)
  assert.equal(v.removed.length,3)
  assert.deepEqual(v.data.get(pin.sha256),sample)
  assert.equal(v.data.size,4)
  assert(await store.put(other,bytes(4,5,6)))
  const loader=new AssetLoader(manifest,{version,store:v.open(),read:assert.fail})
  assert.deepEqual(await loader.load('b',{offline:true}),bytes(4,5,6))
  assert.equal(loader.stats.requests,0)
})

test('denied cleanup never masks a write error, and a fresh index can retry',async()=>{
  const v=volume(),store=v.open()
  v.fail='write'
  v.noRemove=true
  await assert.rejects(store.put(pin.sha256,sample),/write failed/)
  assert.equal(v.data.get(pin.sha256)?.length,1)
  v.fail=null
  v.noRemove=false
  assert.equal(await store.usage(),0)
  assert(!v.data.has(pin.sha256))
  assert(await store.put(pin.sha256,sample))
})

test('slot releases a superseded non-cooperative load and ignores its late rejection',{timeout:1500},async()=>{
  const gate=Promise.withResolvers(),slot=new AssetSlot('prior')
  const loader={load:id=>id==='never'?gate.promise:sample}
  const stale=slot.select(loader,'never')
  const rejected=assert.rejects(stale,cancelled)
  assert.equal(await slot.select(loader,'next'),sample)
  await rejected
  gate.reject(Error('late failure'))
  assert.equal(slot.current,sample)
  assert.equal(slot.generation,1)
  assert.equal(slot.loading,null)
})

test('an ignored abort cannot starve the next request under one-slot and one-asset limits',{timeout:1500},async()=>{
  const start=Promise.withResolvers(),gate=Promise.withResolvers()
  const loader=new AssetLoader(manifest,{version,maxBytes:3,concurrency:1,read:p=>{
    if(p.sha256===pin.sha256){start.resolve();return gate.promise}
    return chunks.get(p.sha256)
  }})
  const slot=new AssetSlot('prior')
  const stale=slot.select(loader,'a')
  await start.promise
  const rejected=assert.rejects(stale,cancelled)
  assert.deepEqual(await slot.select(loader,'b'),bytes(4,5,6))
  await rejected
  gate.resolve(sample)
  assert.equal(loader.reserved,0)
  assert.equal(loader.jobs.size,0)
  assert.equal(loader.stats.peakBytes,3)
  assert.equal(loader.stats.writes,1)
})

test('a cancelled readback cannot delete the next successful retry of the same key',{timeout:1500},async()=>{
  let reads=0,removes=0
  const gate=Promise.withResolvers(),started=Promise.withResolvers()
  const store={
    get(){
      if(++reads===2){started.resolve();return gate.promise}
      return reads<4?null:sample
    },
    put:()=>true,
    remove(){removes++}
  }
  const loader=new AssetLoader(manifest,{version,store,concurrency:1,read:()=>sample})
  const slot=new AssetSlot('prior')
  const old=slot.select(loader,'a')
  await started.promise
  const cancelledOld=assert.rejects(old,cancelled)
  assert.deepEqual(await slot.select(loader,'a'),sample)
  await cancelledOld
  gate.resolve(bytes(0,0,0))
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(removes,0)
  assert.equal(loader.stats.writes,1)
  assert.equal(loader.stats.storageErrors,0)
})

test('bad wx results reject without writing and timeout survives a throwing host abort',async()=>{
  for(const response of [null,{}, {statusCode:404,data:sample.buffer},{statusCode:200,data:[1,2,3]}]){
    const read=inkReader('local',{request({success}){queueMicrotask(()=>success(response))}},{timeout:100})
    const loader=new AssetLoader(manifest,{version,read,retries:0})
    await assert.rejects(loader.load('a'),/HTTP|binary/)
    assert.equal(await loader.store.usage(),0)
  }
  const timeout=inkReader('local',{request(){return {abort(){throw Error('abort failed')}}}},{timeout:10})
  await assert.rejects(timeout(part),{name:'TimeoutError'})
})
