import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock,eyeKernel,plane} from './playback-fixtures.mjs'
import {bindDisplay} from '../lib/host-capabilities.js'
import {createShowcase} from '../lib/showcase.js'
import {createSpatialLayer} from '../lib/spatial.js'
import {createDirectShowcase} from '../lib/rg-direct.js'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {stageSurface} from '../lib/stage-surface.js'
import {scanout} from '../examples/scanout.js'
import {bundleModules} from './bundle.mjs'
import {runInNewContext} from 'node:vm'

function screen(){
  return {...plane(),drawImage(){},save(){},restore(){},setTransform(){},beginPath(){}}
}

test('a changing legacy mask cannot revoke its own veto during one mount',()=>{
  const counts={},mask={}
  for(const name of ['desynchronized','imageDataView','drawImage']){
    counts[name]=0
    Object.defineProperty(mask,name,{get:()=>++counts[name]>1})
  }
  const binding=bindDisplay(screen(),{probeContext:()=>mask})
  assert.deepEqual(counts,{desynchronized:1,imageDataView:1,drawImage:1})
  assert.deepEqual([binding.allowDesynchronized,binding.allowImageDataView,binding.allowDrawImage],[false,false,false])
})

test('direct scheduling never probes canvas factories on an isolated timing host',()=>{
  const clock=new Clock(),reads=[]
  for(const name of ['Canvas','createCanvas','performance'])
    Object.defineProperty(clock,name,{get(){reads.push(name);throw Error('unneeded')}})
  const p=createDirectShowcase(plane(),()=>{},{host:clock})
  try{p.show();p.hide();assert.deepEqual(reads,[])}finally{p.dispose()}
})

test('an explicitly disabled page submission never reads a custom submit getter',()=>{
  const ctx=screen(),host=new Clock()
  const binding=Object.freeze({capabilities:{flush:false},get submit(){assert.fail('disabled')}})
  host.bindContext=()=>binding
  const p=createShowcase(ctx,()=>{},{host})
  try{
    p.setPaused(true);p.show();p.invalidate()
    assert.equal(ctx.flushes,0)
  }finally{p.dispose()}
})

test('an offscreen slot never re-reads the bound native submit getter when queued',()=>{
  const ctx=screen(),host=new Clock(),slots=[]
  let submits=0
  host.createCanvas=()=>{
    let reads=0
    const slot=screen()
    Object.defineProperty(slot,'flush',{get(){
      if(++reads>1)throw Error('reacquired')
      return function(){assert(this===slot,'slot receiver');submits++}
    }})
    slots.push(slot)
    return {getContext:()=>Object.seal(slot)}
  }
  const p=createShowcase(ctx,c=>assert(slots.includes(c)),{host})
  try{
    p.show()
    assert.equal(p.stats().mode,'buffered')
    for(const at of [0,17]){host.pulse(at);host.wake()}
    assert.equal(submits,1)
    assert.equal(ctx.flushes,1)
  }finally{p.dispose()}
})

test('wide spatial uploads preserve custom tile receivers and honor page vetoes',()=>{
  const ctx=screen(),tile=screen(),calls=[]
  const host={bindContext(c){
    if(c===ctx)return {capabilities:{flush:false},get submit(){assert.fail('disabled')}}
    const slot=Object.freeze({submit(){assert(this===slot,'slot receiver');calls.push('submit')}})
    return slot
  }}
  const p=createSpatialLayer(ctx,{x:0,y:0,width:200,height:200},{
    host,snapshot:false,lookahead:false,view:()=>null,surface:()=>({getContext:()=>tile})})
  try{
    p.upload(tile.createImageData(200,200));p.compose()
    assert.deepEqual(calls,['submit'])
    assert.equal(ctx.flushes,0)
  }finally{p.dispose()}
})

test('eye samples the approved constructor and upload lifetime once and never infers persistence',()=>{
  for(const delayed of [false,true]){
    const host=new Clock(),ctx=plane()
    let views=0,leases=0
    const surface=Object.freeze({exclusive:true,synchronous:true,
      get retainsUploads(){assert.equal(++leases,1);return delayed},
      get ImageData(){
        assert.equal(++views,1)
        return class {constructor(data,w,h){Object.assign(this,{data,w,h})}}
      }})
    const p=createEyePlayback(ctx,eyeKernel(),{host,surface,reuse:true})
    try{
      p.play(6)
      assert.equal(p.stats().errors,0)
      assert.equal(p.stats().raster.retained,false)
      assert.equal(views,+!delayed)
      assert.equal(leases,1)
    }finally{p.dispose()}
  }
})

test('unknown upload lifetime never requests an alias probe during playback',()=>{
  const host=new Clock(),ctx=plane(),seen=[]
  host.bindContext=(c,wanted)=>{
    seen.push(wanted?.imageDataView)
    return {capabilities:{putImageData:true},submit:()=>c.flush()}
  }
  const p=createEyePlayback(ctx,eyeKernel(),{host,reuse:true,surface:{get ImageData(){assert.fail('not approved')}}})
  try{
    p.play(6);host.wake()
    assert.deepEqual(seen,[false])
    assert.equal(ctx.flushes,2)
    assert.equal(p.stats().raster.retained,false)
    assert.equal(p.stats().raster.shared,false)
  }finally{p.dispose()}
})

for(const path of ['stage','scanout'])test(path+' binds a display once without re-probing native extensions',()=>{
  const ctx=plane(),reads=[]
  for(const key of ['flush','createPattern','drawImage','fillRect','beginPath','setTransform','getContextAttributes'])
    Object.defineProperty(ctx,key,{get(){reads.push(key);throw Error('forbidden')}})
  let binds=0
  const host={get bindContext(){
    binds++
    return ()=>({capabilities:{flush:false},get submit(){assert.fail('veto')}})
  }}
  if(path==='stage'){
    const viewport={x:0,y:0,width:480,height:352}
    const out=stageSurface(ctx,{viewport,ownsSurface:true,layers:[{transform:{x:0,y:0,scale:1},
      anchor:{x:0,y:0},crop:viewport}]},null,host)
    out.put();out.submit?.()
  }else scanout(ctx,{host}).write(new Uint8ClampedArray(480*352*4),false)
  assert.deepEqual([binds,reads],[1,[]])
})

test('a one-shot global scheduler resolves each member once with a paired canceller',()=>{
  const reads={},scope={}
  for(const field of ['requestAnimationFrame','cancelAnimationFrame','setTimeout','clearTimeout','performance']){
    reads[field]=0
    Object.defineProperty(scope,field,{get(){
      reads[field]++
      return field==='performance'?{now:()=>19}:()=>0
    }})
  }
  const host=runInNewContext(bundleModules(['lib/host-capabilities.js'])+'\nprobeTiming()',scope)
  assert.equal(host.now(),19)
  assert.equal(host.cancelAnimationFrame(host.requestAnimationFrame(()=>{})),0)
  assert.equal(host.clearTimeout(host.setTimeout(()=>{},0)),0)
  assert(Object.values(reads).every(n=>n===1),JSON.stringify(reads))
})

test('a bound spare cannot inspect unused blitting getters even when they would throw',()=>{
  const host=new Clock(),ctx=screen(),denied=[]
  host.createCanvas=()=>({getContext:()=>screen()})
  host.bindContext=c=>{
    const methods={submit:c.flush.bind(c),setTransform:c.setTransform.bind(c),beginPath:c.beginPath.bind(c)}
    if(c===ctx)return {...methods,drawImage:c.drawImage.bind(c)}
    for(const name of ['drawImage','fillRect','canSnapshot'])
      Object.defineProperty(methods,name,{get(){denied.push(name);throw Error('disabled')}})
    return Object.seal(methods)
  }
  const p=createShowcase(ctx,()=>{},{host})
  try{
    p.show()
    assert.deepEqual(denied,[])
    assert.equal(p.stats().mode,'buffered')
  }finally{p.dispose()}
})

test('legacy async scanout never reuses an outstanding upload despite an exclusive declaration',()=>{
  const ctx=plane(),held=[]
  ctx.putImageData=image=>held.push([image,image.data[0]])
  const host={probeContext:()=>({synchronous:false})}
  const display=scanout(ctx,{host,exclusive:true,retained:true},40)
  const frame=new Uint8ClampedArray(ctx.bytes.length)
  for(const k of [1,2,3])assert(display.write(frame.fill(k),true))
  assert.deepEqual(held.map(([image,value])=>[image.h,image.data[0],value]),[[352,1,1],[352,2,2],[352,3,3]])
})

// A successful paint may already be visible. Only the still-current owner
// may issue its pending submission and notification.
for(const kind of ['direct','eye'])for(const action of ['hide','dispose','replace','called','bound']){
  test(kind+' checks ownership during live submission: '+action,()=>{
    const ctx=plane(),host=new Clock(),events=[]
    const paint=ctx.putImageData
    ctx.putImageData=function(...args){events.push('put');paint.apply(this,args)}
    const options={host,onSubmit:()=>events.push('notice'),onError:()=>events.push('error')}
    const bound={capabilities:{},submit(){assert.equal(this,bound);assert.equal(arguments.length,0);events.push('bound')}}
    if(action==='bound')host.bindContext=()=>bound
    const eye=kind==='eye',first=eye?'put':'paint'
    const p=eye?createEyePlayback(ctx,eyeKernel(),options):
      createDirectShowcase(ctx,()=>events.push('paint'),options)
    let once=true
    Object.defineProperty(ctx,'flush',{get(){
      events.push('read')
      if(once){
        once=false
        if(action==='hide')p.hide()
        if(action==='dispose')p.dispose()
        if(action==='replace')eye?p.play(7):p.invalidate()
      }
      return function(){
        assert.equal(this,ctx)
        assert.equal(arguments.length,0)
        events.push('called')
        if(action==='called')p.hide()
      }
    }})
    try{
      if(eye)p.play(6)
      else{p.show();host.wake()}
      if(action==='replace')assert.deepEqual(events,[first,'read',first,'read','called','notice'])
      else if(action==='bound')assert.deepEqual(events,[first,'bound','notice'])
      else{
        assert.deepEqual(events,action==='called'?[first,'read','called']:[first,'read'])
        assert(!host.raf&&!host.timer)
        if(action==='hide'){
          p.show()
          if(!eye)host.wake()
          assert.deepEqual(events,[first,'read',first,'read','called','notice'])
        }
      }
    }finally{p.dispose()}
    assert(!host.raf&&!host.timer)
  })
}

for(const bound of [false,true])for(const submitOnly of [false,true])
  test('scanout rechecks the owner after '+(bound?'adapter':'native')+' lookup in '+(submitOnly?'flush':'write'),()=>{
    const ctx=plane(),adapter={capabilities:{}},events=[]
    const frame=new Uint8Array(ctx.bytes.length),target=bound?adapter:ctx
    let active=true
    const d=scanout(ctx,{host:bound?{bindContext:()=>adapter}:undefined,valid:()=>active})
    const present=()=>submitOnly?d.flush():d.write(frame,false)
    let action='hidden'
    Object.defineProperty(target,bound?'submit':'flush',{get(){
      events.push('read')
      if(action==='hidden')active=false
      if(action==='replace'){action='ok';assert.equal(present(),true)}
      if(action==='denied')throw Error('denied')
      return function(){
        assert.equal(this,target)
        assert.equal(arguments.length,0)
        events.push('call')
        if(action==='throw')throw Error('failed')
      }
    }})
    assert.equal(present(),false)
    assert.deepEqual(events,['read'])
    active=true
    action='replace'
    assert.equal(present(),false)
    assert.deepEqual(events,['read','read','read','call'])
    action='throw'
    assert.throws(present,/failed/)
    action='denied'
    if(bound)assert.throws(present,/denied/)
    else assert.equal(present(),true)
  })


test('native scanout invokes the fetched callable without reading its call property after validation',()=>{
  const ctx=plane(),output=scanout(ctx),events=[]
  function flush(){
    assert.equal(this,ctx)
    assert.equal(arguments.length,0)
    events.push('flush')
  }
  // The function supplied by the host can itself be a proxy. Look up call
  // on a known local function so no getter runs between the check and entry.
  ctx.flush=new Proxy(flush,{get(target,key,receiver){
    if(key==='call'){
      events.push('invalidated')
      output.invalidate()
    }
    return Reflect.get(target,key,receiver)
  }})
  assert.equal(output.flush(),true)
  assert.deepEqual(events,['flush'])
  const error=Error('flush failed')
  ctx.flush=function(){assert.equal(this,ctx);throw error}
  assert.throws(output.flush,e=>e===error)
  ctx.flush=undefined
  assert.equal(output.flush(),true)
  assert.deepEqual(events,['flush'])
})
