import test from 'node:test'
import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import {setImmediate as drain} from 'node:timers/promises'
import {runInNewContext} from 'node:vm'
import {bundleModules} from './bundle.mjs'
import {buildAssets} from './assets.mjs'
import * as runtime from '../lib/host-capabilities.js'
import * as io from '../lib/asset-io.js'
import {AssetLoader,AssetSlot} from '../lib/assets.js'
import {createShowcase} from '../lib/showcase.js'

const bytes=Uint8Array.of(1,2,3),version='host-cycle-1'
const {manifest,chunks}=buildAssets({version,assets:{a:bytes,b:Uint8Array.of(4,5,6)}})
const part=manifest.assets[0].chunks[0],read=p=>chunks.get(p.sha256)
const abort={name:'AbortError'}
const canvas=()=>({save(){},restore(){},clearRect(){},beginPath(){},setTransform(){}})

for(const finalHide of [false,true]){
  test('reentrant visibility stops the stale dispatch and ends '+(finalHide?'hidden':'visible'),async()=>{
    const log=[],visible={A:true,B:true}
    let notify,first=true
    const resources=['A','B'].map(name=>({
      show(){visible[name]=true;log.push('show '+name)},
      hide(){
        visible[name]=false
        log.push('hide '+name)
        if(first){
          first=false
          notify(true)
          if(finalHide)notify(false)
        }
      }
    }))
    const life=runtime.createResourceLifecycle(resources,{events:{onVisibilityChange(fn){notify=fn}}})
    await notify(false)
    assert.deepEqual(visible,{A:!finalHide,B:!finalHide})
    assert.deepEqual(log,['hide A','show A','show B',...finalHide?['hide A','hide B']:[]])
    assert.equal(life.stats().pending,0)
    await life.dispose()
    notify(true)
    assert.deepEqual(visible,{A:!finalHide,B:!finalHide})
  })
}

test('a visibility change inside a method getter invalidates that call before the stale fallback',async()=>{
  const log=[]
  const life=runtime.createResourceLifecycle([{
    get hide(){life.show();return undefined},
    get pressure(){log.push('old getter');return assert.fail},
    show(){log.push('show')}
  }])
  await life.hide()
  assert.deepEqual(log,['show'])
  await life.dispose()
})

test('only opposite intents interrupt a synchronous dispatch and earlier errors remain observable',async()=>{
  const gate=Promise.withResolvers(),log=[]
  let nested
  const life=runtime.createResourceLifecycle([{
    show(){log.push('show A');nested=life.show();life.pressure();return gate.promise},
    pressure(){log.push('pressure A');life.resume()},
    resume(){log.push('resume A')}
  },{
    show(){log.push('show B')},pressure(){log.push('pressure B')},resume(){log.push('resume B')}
  }])
  const showing=life.show()
  assert.equal(nested,showing)
  assert.deepEqual(log,['show A','pressure A','resume A','resume B','show B'])
  assert.equal(life.stats().pending,1)
  await life.hide()
  gate.reject(Error('earlier show failed'))
  await assert.rejects(showing,/earlier show failed/)
  assert.equal(life.stats().pending,0)
  assert.equal(life.stats().lastError,'earlier show failed')
  await life.dispose()
})

test('returning a repeated host notification does not make a dispatch wait on itself',async()=>{
  let notify,calls=0
  const life=runtime.createResourceLifecycle([{hide(){calls++;return notify(false)}}],
    {events:{onVisibilityChange(fn){notify=fn}}})
  const hiding=notify(false)
  await drain()
  assert.equal(life.stats().pending,0)
  await hiding
  assert.equal(calls,1)
  await life.dispose()
})

test('Ink Page lexical timers and Canvas work without leaking into a restricted scope',()=>{
  const source=bundleModules(['lib/host-capabilities.js'])
  const host=runInNewContext(source+'\n'+
    'const Canvas=class {constructor(w,h){this.area=w*h}},setTimeout=()=>0,clearTimeout=id=>id;'+
    'if(globalThis.Canvas||globalThis.setTimeout)throw Error("expected lexical bindings");'+
    '[probeTiming(),probeTiming({})]')
  assert.equal(host[0].createCanvas(8,8).area,64)
  assert.equal(host[0].clearTimeout(host[0].setTimeout(()=>{},10)),0)
  assert.equal(host[1].createCanvas,null)
  assert.equal(host[1].setTimeout,null)
})

test('cached submission uses the real receiver and falls back on optional context methods',()=>{
  let tick=null,submitted=0,drawn=0
  const scope={setTimeout(cb){tick=cb;return 0},clearTimeout(){tick=null}}
  for(const available of [false,true]){
    const screen=Object.seal({...canvas(),beginPath:false,setTransform:false,
      get flush(){
        if(!available)throw Error('denied')
        return function(){assert.equal(this,screen);submitted++}
      }})
    const app=createShowcase(screen,ctx=>{assert.equal(ctx,screen);drawn++},{host:runtime.probeTiming(scope)})
    app.show()
    tick()
    app.setPaused(true)
    app.invalidate()
    app.dispose()
    assert.equal(tick,null)
  }
  assert.equal(drawn,6)
  assert.equal(submitted,3)
})

test('no usable scheduler paints one frame per invalidation and no hidden frames',()=>{
  const modes=[]
  let frames=0
  const app=createShowcase(canvas(),()=>{frames++},{host:runtime.probeTiming({requestAnimationFrame:assert.fail}),
    onMode:(mode,reason)=>modes.push([mode,reason])})
  app.show()
  app.show()
  app.invalidate()
  app.hide()
  app.invalidate()
  app.dispose()
  assert.equal(frames,2)
  assert.deepEqual(modes,[['direct','no-scheduler']])
})

test('showcase releases both surfaces and restores buffering only on explicit resume',()=>{
  let count=0,scheduled=0
  const ctx=()=>({...canvas(),flush(){},drawImage(){}})
  const host=runtime.probeTiming({now:()=>0,createCanvas(){count++;return {getContext:ctx}},
    setTimeout(){scheduled++;return 0},clearTimeout(){scheduled--}})
  const app=createShowcase(ctx(),()=>{},{host})
  app.show()
  assert.equal(app.stats().bytes,2*480*352*4)
  app.pressure()
  assert.equal(app.stats().bytes,0)
  assert(app.stats().blocked)
  app.hide()
  app.show()
  assert.equal(count,2)
  assert(app.resume())
  assert.equal(count,4)
  assert.equal(scheduled,1)
  assert(!app.stats().blocked)
  app.hide()
  assert.equal(app.stats().bytes,0)
  assert.equal(app.stats().peak,2*480*352*4)
  app.dispose()
  assert.equal(scheduled,0)
  assert.equal(app.resume(),false)
})

test('a discarded fetch cancels its unused body once, even after timeout or abort',{timeout:2000},async()=>{
  for(const mode of ['status','timeout','abort']){
    const controller=new AbortController(),gate=Promise.withResolvers()
    let cancelled=0
    const response={status:mode==='status'?503:200,body:{
      getReader:assert.fail,cancel(){cancelled++;return Promise.reject(Error('late cancel'))}
    }}
    const load=io.webReader('local',{timeout:15,fetch:()=>gate.promise})
    const request=load({...part,signal:controller.signal})
    if(mode==='abort')controller.abort()
    if(mode==='status')gate.resolve(response)
    await assert.rejects(request,mode==='status'?/HTTP 503/:mode==='timeout'?{name:'TimeoutError'}:abort)
    gate.resolve(response)
    await drain()
    assert.equal(cancelled,1)
  }
})

test('consumed, locked or forbidden buffered responses cannot be silently reused',async()=>{
  let reads=0
  const fetch=flags=>()=>({status:200,arrayBuffer(){reads++;return bytes.buffer},...flags})
  for(const flags of [{bodyUsed:true},{body:{locked:true}}])
    await assert.rejects(io.webReader('local',{fetch:fetch(flags)})(part),/consumed|locked/)
  await assert.rejects(io.webReader('local',{fetch:fetch({}),requireStream:true})(part),/stream/i)
  assert.equal(reads,0)
  const modes=[]
  const onMode=mode=>modes.push(mode)
  assert.deepEqual(await io.webReader('local',{fetch:fetch({}),onMode})(part),bytes)
  assert.deepEqual(await io.webReader('local',{fetch:()=>new Response(bytes),onMode,requireStream:true})(part),bytes)
  assert.equal(reads,1)
  assert.deepEqual(modes,['buffered','stream'])
})

test('failed event registration leaves no live callbacks and DOM fallback tolerates restricted getters',()=>{
  const doc=new EventTarget(),seen=[]
  let stale
  const source={document:doc,onVisibilityChange(fn){stale=fn;throw Error('failed after install')}}
  const off=runtime.bindHostEvents(source,{onVisibilityChange:v=>seen.push(v)})
  stale(true)
  doc.hidden=true
  doc.dispatchEvent(new Event('visibilitychange'))
  off()
  stale(false)
  assert.deepEqual(seen,[false])
  assert.equal(getEventListeners(doc,'visibilitychange').length,0)
  const denied=new Proxy({},{get(){throw Error('policy')}})
  runtime.bindHostEvents({document:denied},{onVisibilityChange:assert.fail})()
})

test('hide and memory pressure cancel preparation, release owned RAM and allow new work',{timeout:2000},async()=>{
  const doc=new EventTarget()
  const loader=new AssetLoader(manifest,{version,read,maxBytes:3}),slot=new AssetSlot('builtin')
  let memory
  const events={document:doc,onMemoryWarning(fn){memory=fn;return ()=>{memory=null}}}
  const life=runtime.createResourceLifecycle([slot,loader],{events})
  const current=await slot.select(loader,'a')
  const late=Promise.withResolvers(),entered=Promise.withResolvers()
  const stale=slot.select(loader,'b',{prepare(){entered.resolve();return late.promise}})
  const rejected=assert.rejects(stale,abort)
  await entered.promise
  assert.equal(life.stats().resources[0].pending,true)
  doc.hidden=true
  doc.dispatchEvent(new Event('visibilitychange'))
  await rejected
  await drain()
  assert.equal(slot.current,current)
  assert.equal(life.stats().resources[0].loading,false)
  assert.equal(life.stats().resources[1].cacheBytes,0)
  late.reject(Error('stale'))
  doc.hidden=false
  doc.dispatchEvent(new Event('visibilitychange'))
  await slot.select(loader,'a')
  assert.equal(loader.resourceStats().cacheBytes,3)
  await memory()
  assert.equal(loader.resourceStats().cacheBytes,0)
  assert.equal(loader.resourceStats().loads,0)
  assert.equal(loader.resourceStats().jobs,0)
  await slot.select(loader,'b')
  const stopped=life.dispose()
  assert.equal(life.dispose(),stopped)
  await stopped
  assert.equal(memory,null)
  assert.equal(getEventListeners(doc,'visibilitychange').length,0)
  assert.equal(loader.resourceStats().cacheBytes,0)
  assert.equal(loader.resourceStats().cachePeak,6)
  assert.equal(slot.current,null)
  assert.deepEqual(life.stats(),{pending:0,disposed:true,lastError:null,resources:[]})
})

test('one faulty resource cannot skip another cleanup or turn a DOM rejection into an unhandled error',async()=>{
  const seen=[],doc=new EventTarget(),gate=Promise.withResolvers()
  const bad={hide(){throw Error('bad hide')},dispose:async()=>{throw Error('bad close')}}
  const slow={pressure:()=>gate.promise,dispose:()=>seen.push('disposed')}
  const life=runtime.createResourceLifecycle([bad,slow,slow],{events:{document:doc},
    onError:(e,action)=>seen.push([action,e.message])})
  doc.hidden=true
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(life.stats().pending,1)
  gate.resolve()
  await drain()
  assert.equal(life.stats().lastError,'bad hide')
  await assert.rejects(life.dispose(),/bad close/)
  assert.deepEqual(seen,[['hide','bad hide'],'disposed',['dispose','bad close']])
  assert.equal(life.stats().lastError,'bad close')
  assert.equal(life.stats().pending,0)
  assert.equal(getEventListeners(doc,'visibilitychange').length,0)
})

test('an advertised but denied OPFS namespace uses a bounded session-only fallback',async()=>{
  const modes=[]
  const storage={async getDirectory(){throw Object.assign(Error('denied'),{name:'NotSupportedError'})}}
  assert.equal(runtime.probeStorage({storage}).opfs,true)
  const store=await io.openAssetStore(storage,{memoryBytes:3,onMode:(...args)=>modes.push(args)})
  assert.deepEqual(modes,[['memory','NotSupportedError']])
  const loader=new AssetLoader(manifest,{version,store,read})
  await loader.load('a')
  await loader.load('b')
  assert.equal(loader.stats.skipped,1)
  const life=runtime.createResourceLifecycle([loader])
  await life.hide()
  assert.equal(await store.usage(),3)
  await life.dispose()
  const offline=new AssetLoader(manifest,{version,store,read:assert.fail})
  assert.deepEqual(await offline.load('a',{offline:true}),bytes)
  assert.equal(offline.stats.requests,0)
  const owner=runtime.createResourceLifecycle([offline,store])
  await owner.hide()
  assert.equal(await store.usage(),0)
  await assert.rejects(offline.load('a',{offline:true}),/offline/)
  await owner.dispose()
  assert.equal(store.resourceStats().disposed,true)
  assert.throws(()=>store.get(part.sha256,3),/disposed/)
  await assert.rejects(store.put(part.sha256,bytes),/disposed/)
  await assert.rejects(io.openAssetStore(storage,{directory:'../invalid'}),/directory/)
  const none=await io.openAssetStore(null,{maxBytes:0,onMode:(...args)=>modes.push(args)})
  assert.equal(await none.put(part.sha256,bytes),false)
  assert.deepEqual(modes.at(-1),['memory','opfs-unavailable'])
  await none.dispose()
})

test('store disposal waits for commit and keeps offline contents for a fresh handle',{timeout:2000},async()=>{
  const entered=Promise.withResolvers(),commit=Promise.withResolvers()
  let data=null,scans=0
  const dir={
    keys(){scans++;return (data?[part.sha256]:[]).values()},
    getFileHandle(name,{create}){
      assert.equal(name,part.sha256)
      if(!create&&!data)throw Object.assign(Error('missing'),{name:'NotFoundError'})
      return {
        getFile:()=>({size:data.length,arrayBuffer:()=>data.buffer}),
        createWritable:()=>({write:b=>assert.deepEqual(b,bytes),
          async close(){entered.resolve();await commit.promise;data=bytes}})
      }
    }
  }
  const storage={getDirectory:()=>({getDirectoryHandle:()=>dir})}
  const store=await io.openAssetStore(storage,{onMode:mode=>assert.equal(mode,'opfs')})
  assert.equal(scans,0)
  const write=store.put(part.sha256,bytes)
  await entered.promise
  let done=false
  const close=store.dispose().then(()=>{done=true})
  await drain()
  assert(!done)
  commit.resolve()
  assert(await write)
  await close
  await assert.rejects(store.ready(),/disposed/)
  const reopened=await io.openAssetStore(storage)
  const loader=new AssetLoader(manifest,{version,store:reopened,read:assert.fail})
  assert.deepEqual(await loader.load('a',{offline:true}),bytes)
  assert.equal(loader.stats.requests,0)
  assert.equal(await reopened.usage(),3)
  await loader.dispose()
  await reopened.dispose()
})
