import test from 'node:test'
import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import {setImmediate as tick} from 'node:timers/promises'
import {AssetLoader,AssetSlot} from '../lib/assets.js'
import {webReader} from '../lib/asset-io.js'
import {buildAssets} from './assets.mjs'

const data=Uint8Array.of(3,1,4),version='detach'
const {manifest}=buildAssets({version,assets:{a:data}})
const part=manifest.assets[0].chunks[0],abort={name:'AbortError'}
const loader=options=>new AssetLoader(manifest,{version,retries:0,concurrency:1,maxBytes:6,...options})
function idle(io){
  const state=io.resourceStats()
  for(const key of ['active','loads','queued','jobs','bytes'])assert.equal(state[key],0,key)
}

for(const step of ['read','digest','readback']){
  test('late '+step+' cannot change a pressure replacement or its counters',async()=>{
    let held=true,gets=0
    const late=Promise.withResolvers(),started=Promise.withResolvers()
    function stall(){held=false;started.resolve();return late.promise}
    const store={
      get(){
        if(step==='readback'&&++gets===1)return null
        if(held&&step!=='digest')return stall()
        return data
      },
      put:()=>true,remove:assert.fail
    }
    const io=loader({store,read:()=>data,digest:()=>held&&step==='digest'?stall():part.sha256})
    const old=assert.rejects(io.load('a'),abort)
    await started.promise
    await io.pressure()
    await old
    assert.deepEqual(await io.load('a',{offline:true}),data)
    const snapshot={...io.stats}
    if(step==='read')late.reject(Error('abandoned file handle'))
    else late.resolve(step==='digest'?part.sha256:data)
    await tick()
    assert.deepEqual(io.stats,snapshot)
    assert.equal(io.stats.hits,1)
    assert.equal(io.stats.storageErrors,0)
    idle(io)
    await io.dispose()
  })
}

test('an active store failure is still reported and the last retry preserves its error',async()=>{
  const fault=Error('final synchronous failure')
  let attempts=0
  const io=loader({store:{get(){throw Error('store denied')},put:assert.fail},retries:1,
    read(){if(++attempts===1)throw Error('temporary');throw fault}})
  await assert.rejects(io.load('a'),e=>e===fault)
  assert.equal(attempts,2)
  assert.equal(io.stats.storageErrors,1)
  assert.equal(io.stats.lastError,fault.message)
  idle(io)
  await io.dispose()
})

test('shared reads survive one cancellation and release all listeners at the end',async()=>{
  let starts=0,signal
  const gate=Promise.withResolvers(),left=new AbortController(),right=new AbortController()
  const io=loader({store:null,read:p=>{starts++;signal=p.signal;return gate.promise}})
  const stale=assert.rejects(io.load('a',{signal:left.signal}),abort)
  const next=io.load('a',{signal:right.signal})
  left.abort()
  await stale
  assert(!signal.aborted)
  gate.resolve(data)
  assert.deepEqual(await next,data)
  assert.equal(starts,1)
  assert.equal(io.stats.shared,1)
  idle(io)
  for(const s of [signal,left.signal,right.signal])assert.equal(getEventListeners(s,'abort').length,0)
  await io.dispose()
})

for(const kind of ['return','throw']){
  test('reentrant cancellation wins over a final digest '+kind,async()=>{
    let checks=0
    const stop=new AbortController()
    const io=loader({store:null,read:()=>data,digest(){
      if(++checks===1)return part.sha256
      stop.abort()
      if(kind==='throw')throw Error('obsolete digest exception')
      return '0'.repeat(64)
    }})
    await assert.rejects(io.load('a',{signal:stop.signal}),abort)
    assert.equal(io.stats.lastError,null)
    idle(io)
    await io.dispose()
  })
}

test('a late stream completion cannot resume verification or release the lock twice',async()=>{
  const late=Promise.withResolvers(),started=Promise.withResolvers(),events=[]
  const read=webReader('fixture',{requireStream:true,digest(){events.push('digest');return part.sha256},fetch:()=>({
    status:200,body:{getReader:()=>({
      read(){started.resolve();return late.promise},
      cancel(){events.push('cancel');throw Error('cleanup failed')},
      releaseLock(){events.push('unlock')}
    })}
  })})
  const io=loader({read,store:null}),slot=new AssetSlot('original')
  const old=assert.rejects(slot.select(io,'a'),abort)
  await started.promise
  slot.cancel()
  await old
  late.resolve({done:false,value:data})
  await tick()
  assert.equal(slot.current,'original')
  assert.deepEqual(events,['cancel','unlock'])
  idle(io)
  slot.dispose()
  await io.dispose()
})
