import assert from 'node:assert/strict'
import test from 'node:test'
import {getEventListeners} from 'node:events'
import {setImmediate as drain} from 'node:timers/promises'
import {AssetLoader,AssetSlot} from '../lib/assets.js'
import {memoryStore,webReader} from '../lib/asset-io.js'
import {bindContext,createResourceLifecycle} from '../lib/host-capabilities.js'
import {createSpatialLayer} from '../lib/spatial.js'
import {createShowcase} from '../lib/showcase.js'
import {transform} from '../lib/matrix.js'
import {createResourceBudget} from '../lib/resource-budget.js'
import {openAssetSession} from '../examples/assets/session.js'
import {serve} from '../examples/assets/server.mjs'
import {buildAssets} from './assets.mjs'

const version='budget',a=Uint8Array.of(1,2,3),b=Uint8Array.of(4,5,6)
const pack=buildAssets({version,assets:{a,b,both:[a,b]}})
const {manifest,chunks}=pack,read=p=>chunks.get(p.sha256)
const entry=(kind,resource,extra)=>({kind,resource,...extra})
const make=options=>new AssetLoader(manifest,{version,read,...options})

test('one private cache and two borrowers are charged and released once per identity',async()=>{
  const shared=memoryStore(),left=make({store:shared}),right=make({store:shared})
  const own=make({maxCacheBytes:3}),privateStore=own.store
  const loaders=[left,right,own].map((loader,i)=>entry('loader',loader,{name:'loader'+i}))
  const calls=[]
  for(const [label,store] of [['shared',shared],['private',privateStore]]){
    for(const method of ['dispose','pressure']){
      const original=store[method]
      store[method]=()=>{calls.push(label+' '+method);return original()}
    }
  }
  await left.load('a')
  await right.load('a',{offline:true})
  await own.load('both')
  assert.equal(own.stats.skipped,1)
  const group=createResourceBudget([entry('store',privateStore),...loaders,loaders[0]],{limitBytes:2})
  const snapshot=group.stats()
  assert.equal(snapshot.resources.length,5)
  assert.equal(snapshot.bytes,3)
  assert.equal(snapshot.borrowedBytes,3)
  assert.equal(snapshot.overBytes,1)
  assert.equal(snapshot.resources.filter(r=>r.managedBy==='loader2').length,1)
  assert.equal((await group.enforce()).bytes,0)
  assert.deepEqual(calls,['private pressure'])
  assert.equal((await shared.usage()),3)
  assert.deepEqual(await right.load('a',{offline:true}),a)
  const done=group.dispose()
  assert.equal(done,group.dispose())
  await done
  assert.deepEqual(calls,['private pressure','private dispose'])
  assert.equal(group.stats().peak,3)
  assert.deepEqual(group.stats().resources,[])
  const final=make({store:shared})
  const owner=createResourceBudget([entry('loader',final),entry('store',shared),entry('store',shared)])
  assert.equal(owner.stats().bytes,3)
  assert.equal(owner.stats().borrowedBytes,0)
  await owner.pressure()
  await owner.dispose()
  assert.deepEqual(calls.slice(2),['shared pressure','shared dispose'])
  assert.equal(shared.resourceStats().disposed,true)
})

test('sampled peak is simultaneous and a borrowed reader is never closed by the loader',async()=>{
  const pending=Promise.withResolvers(),started=Promise.withResolvers()
  const transport=webReader('fixture',{fetch(){started.resolve();return pending.promise}})
  const loader=make({read:transport})
  const budget=createResourceBudget([entry('loader',loader)])
  const selection=loader.load('a')
  await started.promise
  assert.equal(budget.stats().bytes,3)
  assert.equal(budget.stats().borrowedBytes,3)
  pending.resolve(new Response(a))
  await selection
  assert.equal(budget.stats().bytes,3)
  assert.equal(budget.stats().borrowedBytes,0)
  assert.equal(budget.stats().peak,3)
  assert.equal(budget.stats().resources.reduce((sum,r)=>sum+r.peak,0),9)
  await budget.dispose()
  assert(!transport.stats().disposed)
  transport.dispose()
})

test('denied borrowed telemetry cannot hide the loader reservation or trigger a native read',async()=>{
  const held=Promise.withResolvers()
  const loader=make({store:{get:()=>held.promise,put:assert.fail,get stats(){throw Error('denied')}},
    read:assert.fail})
  const group=createResourceBudget([entry('loader',loader)])
  const pending=assert.rejects(loader.load('a',{offline:true}),{name:'AbortError'})
  const s=group.stats()
  assert.equal(s.bytes,3)
  assert.equal(s.resources[0].cacheKnown,false)
  assert.equal(s.resources[1].bytes,null)
  assert.equal(s.resources[1].lastError,'denied')
  await group.dispose()
  await pending
  held.reject(Error('late'))
})

test('enforce waits and stops at target, host pressure broadcasts without waiting and detaches on close',async()=>{
  const log=[],slow=Promise.withResolvers(),doc=new EventTarget()
  let memory,late
  function resource(name,n){
    let bytes=n,blocked=false
    return {
      stats:()=>({bytes,peak:n,blocked}),
      pressure(){
        log.push(name)
        blocked=true
        if(name==='spatial')return slow.promise.then(()=>{bytes=0})
        bytes=0
      },
      resume(){blocked=false;bytes=n},
      dispose(){log.push('close '+name)}
    }
  }
  const kinds=['slot','loader','io','spatial','cache','store']
  const entries=kinds.map((name,i)=>entry(name,resource(name,i+1))).reverse()
  const budget=createResourceBudget(entries,{limitBytes:11,events:{document:doc,
    onMemoryWarning(fn){memory=late=fn;return ()=>{memory=null}}}})
  assert.equal(budget.stats().bytes,21)
  const trimming=budget.enforce()
  assert.equal(budget.enforce(),trimming)
  assert.deepEqual(log,kinds.slice(0,4))
  assert.equal(budget.stats().pending,1)
  slow.resolve()
  const trimmed=await trimming
  assert.equal(trimmed.bytes,11)
  assert.equal(trimmed.overBytes,0)
  assert.equal(trimmed.pending,0)
  await budget.resume()
  assert.equal(budget.stats().bytes,21)
  log.length=0
  const clearing=memory()
  assert.deepEqual(log,kinds)
  await clearing
  assert.equal(budget.stats().bytes,0)
  await budget.dispose()
  late()
  assert.equal(memory,null)
  assert.equal(getEventListeners(doc,'visibilitychange').length,0)
  assert.deepEqual(log.slice(kinds.length),kinds.map(k=>'close '+k))
})

test('budget ports preserve lifecycle intent across native getters on two resources',async()=>{
  for(const direct of [true,false])for(const [action,next,mode] of [
    ['hide','show','method'],['hide','show','null'],['show','hide','method'],
    ['show','hide','null'],['hide','show','fallback'],['hide','pressure','independent'],
    ['hide','dispose','method'],['show','dispose','null'],
    ['pressure','resume','method'],['resume','pressure','method']
  ]){
    const log=[]
    let notify,owner
    const events={onVisibilityChange(fn){notify=fn}}
    const actors=['a','b'].map(name=>({
      stats:()=>({bytes:1}),show(){log.push(name+' show')},hide(){log.push(name+' hide')},
      pressure(){log.push(name+' pressure')},resume(){log.push(name+' resume')},
      dispose(){log.push(name+' dispose')}
    }))
    const first=actors[0],old=first[action]
    function replace(){
      if(next==='show'||next==='hide')notify(next==='show')
      else owner[next]()
    }
    Object.defineProperty(first,action,{get(){
      if(mode!=='fallback')replace()
      return mode==='null'||mode==='fallback'?null:old
    }})
    if(action==='hide'&&(mode==='null'||mode==='fallback')){
      Object.defineProperty(first,'pressure',{get(){
        log.push('fallback')
        if(mode==='fallback')replace()
        return ()=>log.push('stale pressure')
      }})
    }
    owner=direct?createResourceLifecycle(actors,{events}):
      createResourceBudget(actors.map(r=>entry('cache',r)),{events})
    if(action==='hide'||action==='show')await notify(action==='show')
    else await owner[action]()
    const expected=['a '+next,'b '+next]
    if(mode==='independent')expected.push('a hide','b hide')
    if(mode==='fallback')expected.unshift('fallback')
    assert.deepEqual(log,expected)
    assert.equal(owner.stats().pending,0)
    await owner.dispose()
  }
})

test('resumeCache fallback checks the memory intent before and after the getter',async()=>{
  for(const step of ['resume','resumeCache'])for(const next of ['pressure','dispose','show','hide',null]){
    const log=[]
    let owner
    function nested(method){
      if(method===step&&next)owner[next]()
    }
    const resource={
      stats:()=>({bytes:0}),
      get resume(){nested('resume');return null},
      get resumeCache(){
        log.push('get')
        nested('resumeCache')
        return function(){assert.equal(this,resource);log.push('resume')}
      },
      dispose(){log.push('dispose')},pressure(){log.push('pressure')},
      hide(){log.push('hide')},show(){log.push('show')}
    }
    const direct=createResourceLifecycle([resource])
    owner=direct
    if(step==='resumeCache')await direct.resume()
    assert.deepEqual(log,[]) // raw lifecycle retains the old opt-in boundary
    owner=createResourceBudget([entry('cache',resource)])
    await owner.resume()
    const cancelled=next==='pressure'||next==='dispose'
    const order=next?[next]:[]
    if(step==='resumeCache')order.unshift('get')
    else if(!cancelled)order.push('get')
    if(!cancelled)order.push('resume')
    assert.deepEqual(log,order)
    assert.equal(owner.stats().pending,0)
    await owner.dispose()
    await direct.dispose()
  }
})

test('enforce rechecks the checkpoint after looking up pressure',async()=>{
  for(const next of ['resume','dispose']){
    const log=[]
    const budget=createResourceBudget([entry('cache',{
      stats:()=>({bytes:3}),get pressure(){
        budget[next]()
        return ()=>log.push('stale pressure')
      },
      resumeCache(){log.push('resume')},dispose(){log.push('dispose')}
    })],{limitBytes:0})
    const state=await budget.enforce()
    assert.deepEqual(log,[next])
    assert.equal(state.pending,0)
    assert.equal(state.bytes,next==='resume'?3:0)
    await budget.dispose()
  }
})

test('stale async enforcement cannot clear a cache restored by a newer action',async()=>{
  const gate=Promise.withResolvers(),seen=[]
  const budget=createResourceBudget([
    entry('spatial',{stats:()=>({bytes:1}),pressure:()=>gate.promise}),
    entry('cache',{stats:()=>({bytes:3}),pressure:()=>seen.push('stale'),resume:()=>seen.push('resume')})
  ],{limitBytes:0})
  const pending=budget.enforce()
  await budget.resume()
  gate.resolve()
  assert.equal((await pending).overBytes,4)
  assert.deepEqual(seen,['resume'])
  await budget.dispose()
})

test('errors are observable, an unknown reading and a failing action cannot hide other owners',async()=>{
  const events=[]
  const resource={stats:()=>({bytes:12,cacheBytes:7,wasmBytes:5}),
    pressure(){throw Error('refused')},dispose(){throw Error('close failed')}}
  const next={stats:()=>({bytes:3}),pressure(){events.push('released')},dispose(){events.push('closed')}}
  const bad={get stats(){throw Error('denied')}}
  const budget=createResourceBudget([resource,bad,next].map(x=>entry('cache',x)),{
    limitBytes:1,onError:async(_,action)=>{events.push(action);throw Error('notification failure')}})
  const before=budget.stats()
  assert.equal(before.bytes,15)
  assert.equal(before.incomplete,true)
  assert.equal(before.resources[1].lastError,'denied')
  await assert.rejects(budget.enforce(),/refused/)
  assert.equal(budget.stats().lastError,'refused')
  await assert.rejects(budget.dispose(),/close failed/)
  assert.equal(budget.stats().lastError,'close failed')
  assert.deepEqual(events,['enforce','released','dispose','closed'])
  for(const limitBytes of [-1,1.5,Infinity,NaN])assert.throws(()=>createResourceBudget([],{limitBytes}),RangeError)
  assert.throws(()=>createResourceBudget([entry('cache',resource),entry('cache',resource,{owned:false})]),/conflicting/)
  assert.throws(()=>createResourceBudget([entry('mistake',resource)]),TypeError)
  assert.throws(()=>make({maxCacheBytes:-1}),RangeError)
})

test('synchronous cancellation and unsubscribe join the same lifecycle promise, including failure',async()=>{
  const gate=Promise.withResolvers()
  let nested,fromOff,fromAbort,stale
  const life=createResourceLifecycle([{
    pressure(){fromAbort=life.pressure();return fromAbort},
    dispose(){nested=life.dispose();return gate.promise}
  }],{events:{onMemoryWarning(fn){stale=fn;return ()=>{fromOff=life.dispose();stale()}}}})
  const clearing=life.pressure()
  assert.equal(clearing,fromAbort)
  await clearing
  const closing=life.dispose()
  assert.equal(nested,closing)
  assert.equal(fromOff,closing)
  gate.reject(Error('close failure'))
  await assert.rejects(closing,/close failure/)
  assert.equal(life.stats().pending,0)
})

test('an async unsubscribe failure cannot reactivate stale listeners or read a disabled off getter',async()=>{
  let stale,called=0,lookups=0
  const life=createResourceLifecycle([{pressure(){called++}}],{events:{
    onMemoryWarning(fn){stale=fn;return async()=>{stale();throw Error('late off failure')}},
    get offMemoryWarning(){lookups++;throw Error('not needed')}
  }})
  await life.dispose()
  await drain()
  stale()
  assert.deepEqual([called,lookups],[0,0])
})

test('slot cancellation may dispose the budget from inside a native abort without losing the close ticket',async()=>{
  const started=Promise.withResolvers(),late=Promise.withResolvers()
  let nested
  const slot=new AssetSlot('built-in'),loader=make({read:p=>{
    p.signal.addEventListener('abort',()=>{nested=budget.dispose()},{once:true})
    started.resolve()
    return late.promise
  }})
  const budget=createResourceBudget([entry('loader',loader),entry('slot',slot)])
  const abandoned=assert.rejects(slot.select(loader,'a'),{name:'AbortError'})
  await started.promise
  const done=budget.dispose()
  assert.equal(done,nested)
  late.reject(Error('late'))
  await Promise.all([done,abandoned])
  assert.equal(slot.current,null)
  assert.equal(loader.resourceStats().active,0)
  assert.equal(budget.stats().bytes,0)
})

const clip={x:140,y:35,width:200,height:256}
const tileBytes=4*clip.width*clip.height
const view=()=>transform(0,0,0,0,.12)
function screen(){
  return {clearRect(){},drawImage(){},save(){},restore(){},transform(){},createPattern(){return {}},
    setTransform(){},fillRect(){},flush(){}}
}
test('spatial byte limits and disabled masks avoid forbidden native getters and keep direct presentation',()=>{
  let reads=0
  const denied=()=>{reads++;throw Error('denied')}
  const mask={flush:false,createPattern:false,putImageData:false,beginPath:false,drawImage:false,
    setTransform:false,fillRect:false,desynchronized:false,imageDataView:false}
  bindContext(new Proxy({},{get:denied}),new Proxy({},{get:denied}),mask)
  for(const limitBytes of [0,tileBytes,2*tileBytes]){
    const ctx=screen()
    if(!limitBytes)Object.defineProperty(ctx,'createPattern',{get:denied})
    const layer=createSpatialLayer(ctx,clip,{view,limitBytes,surface:()=>({
      getContext:()=>({putImageData(){},flush(){},get createPattern(){return denied()}})
    })})
    layer.upload({});layer.compose();layer.prepare({},2)
    const s=layer.stats()
    assert.equal(s.bytes,limitBytes)
    assert.equal(s.snapshotBytes+s.prefetchBytes,limitBytes)
    assert.equal(layer.canPrepare,limitBytes===2*tileBytes)
    layer.pressure()
    assert.equal(layer.stats().bytes,0)
    assert(!layer.use(2))
    assert(layer.resume())
    layer.dispose()
    layer.dispose()
    assert(!layer.resume())
  }
  assert.equal(reads,0)
})

test('a spare overwritten during reentrant cancellation cannot publish either index',()=>{
  let opened=0,abort=false,submits=0
  const layer=createSpatialLayer(screen(),clip,{view,surface(){
    const spare=opened++>0
    return {getContext:()=>({putImageData(){
      if(spare&&abort){
        assert(!layer.use(1))
        layer.pressure()
      }
    },flush(){submits++}})}
  }})
  layer.prepare({},1)
  abort=true
  layer.prepare({},2)
  assert(!layer.use(1)&&!layer.use(2))
  assert.equal(submits,1)
  assert.equal(layer.stats().bytes,0)
  layer.dispose()
})

for(const key of ['beginPath','setTransform'])test('Canvas Boost spare skips vetoed '+key+' getter even during fallback',()=>{
  const page={...screen(),beginPath(){}}
  let reads=0,frames=0,pulse=null
  const host={
    now:()=>0,requestAnimationFrame:fn=>{pulse=fn;return 0},cancelAnimationFrame:()=>{pulse=null},
    setTimeout:assert.fail,clearTimeout:assert.fail,
    probeContext:ctx=>ctx===page?{}:{[key]:false},
    createCanvas(){
      const spare={...screen(),beginPath(){}}
      Object.defineProperty(spare,key,{get(){reads++;throw Error('vetoed')}})
      return {getContext:()=>spare}
    }
  }
  const app=createShowcase(page,ctx=>{assert.equal(ctx,page);frames++},{host})
  app.show()
  assert.equal(app.stats().detail.fallback,'no-offscreen')
  pulse()
  const late=pulse
  app.dispose()
  late()
  assert.equal(frames,1)
  assert.equal(reads,0)
  assert.equal(pulse,null)
})

test('real Node HTTP loopback consumes the demo session, offline hits and pressure without network retry',async t=>{
  const server=await serve(pack)
  t.after(()=>server.close())
  const doc=new EventTarget()
  const {slot,loader,budget,mode}=await openAssetSession({manifest,version,initial:'built-in',
    base:server.url+'/chunks',storage:null,encodings:['gzip','identity'],events:{document:doc}})
  t.after(()=>budget.dispose())
  assert.equal(mode,'memory')
  const sample=[]
  const first=await slot.select(loader,'both',{onProgress:()=>sample.push(budget.stats().bytes)})
  assert.deepEqual(first,Uint8Array.from([...a,...b]))
  assert.equal(server.requests.length,2)
  assert(server.requests.every(r=>r.encoding==='gzip'))
  assert(sample.every(n=>n>=6))
  assert.equal(budget.stats().bytes,6)
  assert.equal((await budget.enforce()).bytes,6)
  await slot.select(loader,'a',{offline:true})
  assert.equal(server.requests.length,2)
  doc.hidden=true
  doc.dispatchEvent(new Event('visibilitychange'))
  await drain()
  assert.equal(budget.stats().bytes,0)
  assert.deepEqual(slot.current,a)
  await assert.rejects(slot.select(loader,'a',{offline:true}),/offline/)
  assert.equal(server.requests.length,2)
  await budget.resume()
  assert.deepEqual(await slot.select(loader,'a'),a)
  assert.equal(server.requests.length,3)
  await budget.dispose()
  assert.equal(getEventListeners(doc,'visibilitychange').length,0)
})
