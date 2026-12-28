import test from 'node:test'
import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import {bundleModules} from './bundle.mjs'
import {bindSubmission,probeContext,openContext,tryPattern,probeStorage,probeTiming,bindHostEvents} from '../lib/host-capabilities.js'
import {createShowcase} from '../lib/showcase.js'
import {AssetLoader,AssetSlot} from '../lib/assets.js'
import {memoryStore,webReader} from '../lib/asset-io.js'
import {buildAssets} from './assets.mjs'

const version='host-v1',sample=Uint8Array.of(1,2,3)
const {manifest,chunks}=buildAssets({version,assets:{one:sample,two:Uint8Array.of(4,5,6)}})
const cancelled={name:'AbortError'}
const read=part=>chunks.get(part.sha256)

test('context capabilities probe once without writes, including optional ImageData view support',()=>{
  const source={getContextAttributes:()=>({desynchronized:true}),flush:assert.fail,
    createPattern:assert.fail,setTransform:assert.fail,putImageData:assert.fail}
  const supported={ImageData:class {constructor(data){this.data=data}}}
  assert.deepEqual(probeContext(source,supported),{flush:true,desynchronized:true,createPattern:true,
    setTransform:true,putImageData:true,imageDataView:true})
  assert.equal(probeContext(source,{ImageData:class {constructor(data){this.data=data.slice()}}}).imageDataView,false)
  const denied=new Proxy({},{get(){throw Error('denied')}})
  assert.deepEqual(probeContext(denied,denied),{flush:false,desynchronized:false,createPattern:false,
    setTransform:false,putImageData:false,imageDataView:false})
  assert.deepEqual(probeStorage(denied,denied),{opfs:false,crypto:false,stream:false,sensor:false})
  assert.deepEqual(probeStorage({storage:{getDirectory:assert.fail}},{
    crypto:{subtle:{digest:assert.fail}},ReadableStream:class {getReader(){}},
    RelativeOrientationSensor:class {constructor(){assert.fail('must not request a sensor')}}
  }),{opfs:true,crypto:true,stream:true,sensor:true})
})

test('single argument contexts, failed pattern snapshots and absent extensions use direct fallback',()=>{
  for(const fault of [false,true]){
    const modes=[],calls=[]
    const onMode=(...mode)=>modes.push(mode)
    const context={createPattern(){if(fault)throw Error('no pattern');return null}}
    const canvas={getContext(...args){
      calls.push(args)
      if(args.length===1)return context
      if(fault)throw Error('unknown option')
      return null
    }}
    assert.equal(openContext(canvas,{desynchronized:true,onMode}),context)
    assert.deepEqual(calls,[['2d',{desynchronized:true}],['2d']])
    assert.equal(tryPattern(context,canvas,onMode),null)
    assert.deepEqual(modes,[['direct','desynchronized-unavailable'],['direct','pattern-unavailable']])
  }
  const surface={},pattern={}
  const ctx={createPattern(c,repeat){assert.equal(c,surface);assert.equal(repeat,'no-repeat');return pattern}}
  assert.equal(tryPattern(ctx,surface,assert.fail),pattern)
  const src=bundleModules(['lib/host-capabilities.js'])
  assert.equal(new Function(src+'\nreturn probeContext({}).flush')(),false)
})

test('showcase caches host capabilities, binds timing receivers and preserves timer cancellation for handle zero',()=>{
  const calls=[]
  let probes=0,tick
  const scope={
    performance:{t:7,now(){return this.t}},
    requestAnimationFrame:assert.fail,
    setTimeout(cb){assert.equal(this,scope);tick=cb;return 0},
    clearTimeout(id){assert.equal(this,scope);assert.equal(id,0);tick=null}
  }
  const host=probeTiming(scope)
  assert.equal(host.requestAnimationFrame,null)
  assert.equal(host.now(),7)
  assert.equal(probeTiming({setTimeout:assert.fail}).setTimeout,null)
  const screen={getContextAttributes(){probes++},save(){},restore(){},setTransform(){},beginPath(){},clearRect(){}}
  const player=createShowcase(screen,ctx=>assert.equal(ctx,screen),{host,onMode:(...mode)=>calls.push(mode)})
  player.show()
  tick()
  player.setPaused(true)
  player.invalidate()
  player.setPaused(false)
  tick()
  player.hide()
  assert.equal(tick,null)
  player.dispose()
  assert.deepEqual(calls,[['direct','no-flush']])
  assert.equal(probes,1)
})

test('host bridge forwards memory, visibility, thermal and low power signals and unsubscribes once',async()=>{
  const events=[],listeners=new Map()
  let removals=0
  const source={
    onMemoryWarning(f){listeners.set('memory',f);return ()=>{removals++;throw Error('off failed')}},
    onVisibilityChange(f){listeners.set('visible',f)},
    offVisibilityChange(f){assert.equal(f,listeners.get('visible'));removals++},
    onThermal(f){listeners.set('thermal',f)},
    onLowPower(f){listeners.set('power',f)}
  }
  const stop=bindHostEvents(source,{onMemoryWarning:async()=>{events.push('pressure');return true},
    onVisibilityChange:v=>events.push(v?'show':'hide'),onThermal:x=>events.push(x),onLowPower:x=>events.push(x)})
  assert.equal(await listeners.get('memory')(),true)
  for(const [key,value] of [['visible',false],['visible',true],['thermal','hot'],['power',true]])
    listeners.get(key)(value)
  stop()
  stop()
  for(const callback of listeners.values())callback(false)
  assert.equal(removals,2)
  assert.deepEqual(events,['pressure','hide','show','hot',true])
})

test('DOM visibility fallback cancels work, drops owned cache and retains the last actor until disposal',async()=>{
  const doc=new EventTarget(),loader=new AssetLoader(manifest,{version,read}),slot=new AssetSlot('builtin')
  const current=await slot.select(loader,'one')
  assert.equal(loader.resourceStats().cacheBytes,3)
  let pressure
  const stop=bindHostEvents({document:doc,onVisibilityChange(){throw Error('unsupported')}},{
    onVisibilityChange:visible=>{if(!visible){slot.pressure();pressure=loader.pressure()}}
  })
  const pending=slot.select(loader,'two')
  doc.hidden=true
  doc.dispatchEvent(new Event('visibilitychange'))
  await assert.rejects(pending,cancelled)
  await pressure
  assert.equal(slot.current,current)
  assert.equal(slot.loading,null)
  assert.equal(loader.reserved,0)
  assert.equal(loader.resourceStats().cacheBytes,0)
  await assert.rejects(loader.load('one',{offline:true}),/offline/)
  assert.match(loader.resourceStats().lastError,/offline/)
  await slot.select(loader,'one')
  stop()
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(loader.resourceStats().cacheBytes,3)
  slot.dispose()
  await loader.dispose()
  slot.dispose()
  await loader.dispose()
  assert.equal(slot.current,null)
  assert.equal(loader.resourceStats().cacheBytes,0)
  assert.equal(loader.resourceStats().blocked,true)
  await assert.rejects(loader.load('one'),/disposed/)
  await assert.rejects(slot.select(loader,'one'),/disposed/)
})

test('release of a loader preserves a shared offline store and aborts active and queued work',async()=>{
  const store=memoryStore(),started=Promise.withResolvers()
  const loader=new AssetLoader(manifest,{version,store,concurrency:1,read:async p=>{
    if(read(p)[0]===1)return read(p)
    started.resolve()
    return new Promise(()=>{})
  }})
  await loader.load('one')
  const active=loader.load('two')
  await started.promise
  const queued=loader.load('one',{offline:true})
  await loader.dispose()
  assert.deepEqual([loader.jobs.size,loader.loads.size,loader.active,loader.reserved,loader.queue.length],[0,0,0,0,0])
  await Promise.all([assert.rejects(active,cancelled),assert.rejects(queued,cancelled)])
  const reopened=new AssetLoader(manifest,{version,store,read:assert.fail})
  assert.deepEqual(await reopened.load('one',{offline:true}),sample)
  assert.equal(reopened.stats.requests,0)
  await store.pressure()
  assert.equal(await store.usage(),0)
})

test('repeated replacement and pressure release assembly, listeners, queue and RAM cache',async()=>{
  const loader=new AssetLoader(manifest,{version,maxBytes:3,concurrency:1,read})
  const slot=new AssetSlot(null)
  const signal=new AbortController().signal
  for(let round=0;round<100;round++){
    const old=slot.select(loader,'one',{signal})
    const fresh=slot.select(loader,'two',{signal})
    await assert.rejects(old,cancelled)
    await fresh
    await loader.pressure()
    assert.equal(slot.loading,null)
    assert.equal(getEventListeners(signal,'abort').length,0)
    assert.deepEqual([loader.loads.size,loader.jobs.size,loader.queue.length,loader.reserved,loader.active],[0,0,0,0,0])
    assert.equal(loader.resourceStats().cacheBytes,0)
    assert.equal(loader.resourceStats().peak,3)
  }
  assert.equal(slot.generation,100)
})

test('standalone browser and Ink lists remain valid with offline HTTP transports excluded',()=>{
  const src=bundleModules(['lib/asset-io.js','lib/assets.js'])
  const prefix=src.split('// Optional HTTP transports')[0]
  assert.doesNotMatch(prefix,/globalThis\.fetch|wx\.request/)
  assert.equal(typeof new Function(src+'\nreturn AssetLoader')(),'function')
})

test('damaged no-stream bytes never enter RAM and only the failed encoding is retried',async()=>{
  const calls=[]
  const loader=new AssetLoader(manifest,{version,retries:0,encodings:['br','gzip','identity'],
    read:webReader('local',{fetch:url=>{
      calls.push(url)
      return {status:200,arrayBuffer:()=>url.endsWith('.br')?new ArrayBuffer(3):sample.buffer}
    }})})
  assert.deepEqual(await loader.load('one'),sample)
  assert.deepEqual(await loader.load('one',{offline:true}),sample)
  assert.equal(loader.stats.invalid,1)
  assert.equal(loader.stats.writes,1)
  assert.equal(calls.length,2)
  assert(calls[0].endsWith('.br')&&calls[1].endsWith('.gz'))
})


test('public submission ignores extra positions, with single-read options and live receiver',()=>{
  assert.equal(bindSubmission.length,2)
  const veto=()=>false
  const stop=Object.freeze(function(){throw Error('foreign fourth argument')})
  const opaque=new Proxy({},{get:stop})
  for(const extra of [opaque,null,stop,veto,undefined,true,0,{}]){
    const reads=[],options=new Proxy({},{
      get(_,key){reads.push(key);return false}
    })
    let n=0
    const ctx={flush(){assert.equal(this,ctx);assert.equal(arguments.length,0);return ++n}}
    const binding=bindSubmission.call(opaque,ctx,null,options,extra,stop)
    assert.deepEqual(reads,['upload','view','live'])
    assert.deepEqual(Object.keys(binding),['mask','submit','allowed'])
    assert.equal(binding.submit.length,0)
    assert.equal(binding.submit(opaque),1)
    const error=Error('real submit error')
    ctx.flush=()=>{throw error}
    assert.throws(binding.submit,e=>e===error)
    Object.defineProperty(ctx,'flush',{get(){n++;throw error}})
    assert.equal(binding.submit(),undefined)
    assert.equal(n,2)
  }
})

test('public submission preserves bound arity and arguments despite spare parameters',()=>{
  const never=()=>{throw Error('disabled')}
  for(const extra of [never,{},null]){
    const ctx={},endpoint={submit(x,y){assert.equal(this,endpoint);return [x,y]}}
    const host={bindContext(t){assert.equal(this,host);assert.equal(t,ctx);return endpoint}}
    const {submit}=bindSubmission(ctx,host,{},extra)
    assert.equal(submit.length,2)
    assert.deepEqual(submit(4,5),[4,5])
    endpoint.capabilities={flush:false}
    Object.defineProperty(endpoint,'submit',{get:never})
    assert.equal(bindSubmission(ctx,host,{},extra).submit,null)
  }
})
