import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {bundleModules} from './bundle.mjs'
import {Clock,eyeKernel,plane} from './playback-fixtures.mjs'
import {probeTiming,bindContext,probeContext} from '../lib/host-capabilities.js'
import {createDirectShowcase} from '../lib/rg-direct.js'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {createPlaybackTrace} from '../lib/playback-trace.js'
import {createShowcase} from '../lib/showcase.js'
import {webReader,sha256} from '../lib/asset-io.js'

const modes=['direct','eye']
function start(mode,ctx,host){
  if(mode==='eye'){
    const p=createEyePlayback(ctx,eyeKernel(),{host})
    p.play(6)
    return p
  }
  const p=createDirectShowcase(ctx,()=>{},{host})
  p.setPaused(true);p.show()
  return p
}
for(const mode of modes){
  test(mode+' rejects a native flush read under a legacy veto',()=>{
    const host=new Clock(),ctx=plane()
    let reads=0
    Object.defineProperty(ctx,'flush',{get(){reads++;throw Error('forbidden')}})
    host.probeContext=()=>({flush:false})
    const p=start(mode,ctx,host)
    p.invalidate()
    assert.equal(reads,0)
    assert(!p.stats().lastError)
    p.dispose()
  })

  test(mode+' resolves one bound submit with its owner and no native or disabled access',()=>{
    for(const veto of [true,false]){
      let binds=0,reads=0,calls=0,raw=0
      const host=new Clock(),ctx=plane()
      Object.defineProperty(ctx,'flush',{get(){raw++;throw Error('wrong receiver')}})
      const methods={capabilities:{flush:!veto},get submit(){
        reads++
        if(veto)throw Error('disabled submit getter')
        return function(){assert.equal(this,methods);calls++}
      }}
      Object.defineProperty(host,'bindContext',{get(){
        binds++
        return function(c){assert.equal(this,host);assert.equal(c,ctx);return methods}
      }})
      host.probeContext=assert.fail
      const p=start(mode,ctx,host)
      assert.deepEqual([binds,reads,calls,raw],[1,+!veto,+!veto,0])
      assert(!p.stats().lastError)
      p.dispose()
    }
  })

  test(mode+' never requests unrelated screen methods on a restricted binding',()=>{
    const ctx=plane(),host=new Clock(),seen=[]
    for(const k of ['getContextAttributes','setTransform','fillRect','drawImage','createPattern','beginPath'])
      Object.defineProperty(ctx,k,{get(){seen.push(k);throw Error('forbidden')}})
    Object.seal(ctx)
    host.bindContext=(c,wanted)=>bindContext(c,{},wanted)
    const p=start(mode,ctx,host)
    assert.deepEqual(seen,[])
    assert.equal(ctx.flushes,1)
    p.dispose()
  })
}

test('eye refuses a vetoed mandatory upload without reading the native getter',()=>{
  let reads=0
  const host=new Clock(),ctx=plane()
  Object.defineProperty(ctx,'putImageData',{get(){reads++;throw Error('disabled upload')}})
  host.probeContext=()=>({putImageData:false})
  assert.throws(()=>createEyePlayback(ctx,eyeKernel(),{host}),/upload unavailable/)
  assert.equal(reads,0)
})

test('direct cancels a matched timer pair and ignores a stale wake on remount',()=>{
  let timer,cleared=0,paints=0
  const host={now:()=>0,setTimeout(f){timer=f;return 0},
    clearTimeout(id){assert.equal(id,0);cleared++}}
  const p=createDirectShowcase({},()=>{paints++},{host})
  p.show()
  const stale=timer
  host.clearTimeout=()=>assert.fail('not the matching timer owner')
  p.hide();stale()
  assert.equal(paints,1)
  assert.equal(cleared,1)
  p.dispose()
})

test('trace handles a denied flush getter and keeps the original native receiver when not timing it',()=>{
  const trace=createPlaybackTrace({now:()=>0})
  for(const enabled of [false,true]){
    const denied={get flush(){throw Error('denied')}}
    assert.equal(trace.surface(denied,enabled).flush,undefined)
  }
  let n=0
  const ctx=Object.freeze({get flush(){
    if(n++)throw Error('duplicate access')
    return function(){assert.equal(this,ctx)}
  }})
  trace.surface(ctx,false).flush()
  assert.equal(n,1)
})

test('masked spare probes only clean and submit methods and preserves the native drawing receiver',()=>{
  const screen={clearRect(){},save(){},restore(){},beginPath(){},setTransform(){},flush(){},drawImage(){}}
  const denied=[],slots=[],drawn=[]
  const host=new Clock()
  host.bindContext=(ctx,mask)=>bindContext(ctx,{},mask)
  host.createCanvas=()=>{
    const slot={clearRect(){},save(){},restore(){},beginPath(){},setTransform(){},flush(){}}
    for(const key of ['createPattern','putImageData','getContextAttributes','fillRect','drawImage'])
      Object.defineProperty(slot,key,{get(){denied.push(key);throw Error('not needed')}})
    slots.push(Object.seal(slot))
    return {getContext:()=>slot}
  }
  const player=createShowcase(screen,c=>drawn.push(c),{host})
  player.show()
  host.pulse(20);host.wake()
  assert.equal(player.stats().detail.mode,'buffered')
  assert(drawn.some(x=>slots.includes(x)))
  assert.deepEqual(denied,[])
  player.dispose()
})

test('explicit masks never touch denied native getters or a disabled ImageData constructor',()=>{
  const disabled=Object.fromEntries(['flush','createPattern','setTransform','putImageData','imageDataView',
    'desynchronized','fillRect','drawImage','beginPath'].map(k=>[k,false]))
  const seen=[],unavailable=new Proxy({},{get(_,k){seen.push(k);throw Error('getter')}})
  const result=probeContext(unavailable,unavailable,disabled)
  assert(Object.values(result).every(v=>v===false))
  assert.deepEqual(seen,[])
  const host=probeTiming({requestAnimationFrame:assert.fail,clearTimeout:assert.fail})
  assert.equal(host.requestAnimationFrame,null)
  assert.equal(host.clearTimeout,null)
})

test('bundled timing keeps a lexical registration paired with the original unregistration',()=>{
  const source=bundleModules(['lib/host-capabilities.js'])
  const result=runInNewContext(source+'\n'+
    'let setTimeout=()=>0,clearTimeout=id=>id,requestAnimationFrame=()=>7,cancelAnimationFrame=id=>id;'+
    'const host=probeTiming(),id=host.setTimeout(()=>{},1),raf=host.requestAnimationFrame(()=>{});'+
    'cancelAnimationFrame=clearTimeout=()=>-1;[host.clearTimeout(id),host.cancelAnimationFrame(raf)]')
  assert.deepEqual([...result],[0,7])
})

for(const streamed of [false,true])test('WebView reads the '+(streamed?'reader':'buffer')+' getter once on its owner',async()=>{
  const sample=Uint8Array.of(1,2,3),part={sha256:await sha256(sample),bytes:3,encoding:'identity'}
  let calls=0,read=0
  const body={get getReader(){
    if(!streamed)return undefined
    if(calls++)throw Error('reader reacquired')
    return function(){
      assert.equal(this,body)
      return {read(){return read++?{done:true}:{done:false,value:sample}},releaseLock(){}}
    }
  }}
  const response={status:200,body,get arrayBuffer(){
    if(calls++)throw Error('buffer reacquired')
    return function(){assert.equal(this,response);return sample.buffer}
  }}
  const load=webReader('fixture',{fetch:async()=>response})
  assert.deepEqual(await load(part),sample)
  assert.equal(calls,1)
})

test('a trace surface respects an explicit mask before both timed and untimed hooks',()=>{
  const denied=[],ctx=new Proxy({},{get(_,key){denied.push(key);throw Error('denied')}})
  const trace=createPlaybackTrace({now:()=>0})
  const mask=Object.freeze({flush:false,createImageData:false,putImageData:false,clearRect:false})
  for(const timed of [true,false])assert.deepEqual(trace.surface(ctx,timed,mask),{})
  assert.deepEqual(denied,[])
})

test('a native stream acquisition error remains fatal and never consumes a second body',async()=>{
  const sample=Uint8Array.of(4),part={sha256:await sha256(sample),bytes:1,encoding:'identity'}
  for(const mode of ['access','call']){
    let reads=0,buffered=0
    const body={get getReader(){
      reads++
      if(mode==='access')throw Error('denied access')
      return ()=>{throw Error('denied call')}
    }}
    const read=webReader('fixture',{fetch:async()=>({status:200,body,arrayBuffer(){buffered++}})})
    await assert.rejects(read(part),new RegExp('denied '+mode))
    assert.deepEqual([reads,buffered],[1,0])
  }
})
