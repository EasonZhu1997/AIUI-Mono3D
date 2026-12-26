import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock,plane} from './playback-fixtures.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {createQualityStage} from '../lib/quality.js'
import {CharacterRack} from '../lib/character.js'
import {PlaybackMetrics,samePose} from '../lib/playback-metrics.js'

const {meta,files}=gymAssets()
const one={asset:'original',clip:'jog'}
const two=[one,{asset:'original',clip:'boxing',transform:{x:126,yaw:22}}]
function run(t,layers,options={}){
  const host=new Clock(),ctx=plane(),errors=[],bindings=[]
  let serial=0,observer
  host.bindContext=()=>{
    const id=++serial
    return {submit(){bindings.push(id);ctx.flush()}}
  }
  const p=createQualityStage(ctx,{host,meta,read:id=>files[id],now:()=>0,scene:{layers},
    profile:{warm:true,hz:40},plugins:[{install(api){observer=api}}],
    onError:e=>errors.push(e),...options})
  t.after(async()=>{await p.dispose();assert(!host.timer&&!host.raf);assert.deepEqual(errors,[])})
  return {p,ctx,host,bindings,observer}
}

// Count actual distinct backing stores, including the ones retained by
// metrics after hide(). Verify both live comparison keys before every write.
function watch(t){
  const submit=PlaybackMetrics.prototype.submit,buffers=new Set()
  let metrics,first,last,stable=true
  t.mock.method(PlaybackMetrics.prototype,'submit',function(at,key,info){
    metrics=this
    if(first)stable&&=samePose(first,this.initial)&&samePose(last,this.prev)
    first??=key.slice()
    last=key.slice()
    buffers.add(key.buffer)
    return submit.call(this,at,key,info)
  })
  return ()=>{
    assert(stable,'a pending frame overwrote an active pose comparison')
    const held=new Set([metrics.initial.buffer,metrics.prev.buffer])
    const size=set=>[...set].reduce((bytes,b)=>bytes+b.byteLength,0)
    return {allocations:buffers.size,bytes:size(buffers),held:size(held)}
  }
}

test('a held single actor never pins its whole motion through observer keys',async t=>{
  const inspect=watch(t),{p,host,ctx,observer}=run(t,[one])
  assert(await p.prepare())
  assert(await p.show())
  host.advance(75)
  p.setPaused(true)
  const screen=ctx.bytes.slice(),changes=observer.metrics().pose.count
  assert.equal(changes,3)
  await p.hide()
  t.diagnostic(JSON.stringify({layers:1,...inspect()}))
  assert(inspect().held<=2*1344)
  assert(Object.values(p.stats().quality.memory).every(n=>!n))
  host.advance(4000)
  assert(await p.prepare())
  assert(await p.show())
  assert.deepEqual(ctx.bytes,screen)
  assert.equal(observer.metrics().pose.count,changes)
  assert(!host.timer&&!host.raf)
})

test('two layers reuse bounded keys without mutating metric history on a reentrant cut',async t=>{
  const inspect=watch(t),{p,host,ctx,observer}=run(t,two)
  assert(await p.show())
  host.advance(200)
  assert.equal(observer.metrics().submit.count,9)
  assert.equal(observer.metrics().pose.count,8)
  assert.equal(observer.metrics().firstToChangeMs,25)
  t.diagnostic(JSON.stringify({layers:2,submissions:9,...inspect()}))
  // Trigger another cut after rasterization but before the old frame can commit.
  const flush=ctx.flush
  ctx.flush=function(){
    this.flush=flush
    this.flush()
    host.now=function(){delete this.now;p.seek('0',0);return this.nowMs}
  }
  host.wake()
  assert.equal(observer.metrics().submit.count,10)
  assert.equal(observer.metrics().pose.count,9)
  assert.equal(p.stats().layers[0].row,0)
  assert(inspect().allocations<=3)
  assert(inspect().held<=2*2*1344)
})

test('pressure before a prepare releases the initial binding and rebinds only when shown',async t=>{
  const {p,bindings}=run(t,[one])
  const initial=p.stats().quality.memory.surfaceBytes
  await p.pressure()
  const after=p.stats().quality.memory.surfaceBytes
  t.diagnostic(JSON.stringify({initial,after}))
  assert.equal(after,0)
  assert(await p.prepare())
  assert.equal(p.stats().quality.memory.surfaceBytes,0)
  assert(await p.show())
  assert.deepEqual(bindings,[2])
})

test('a late read cannot replace a shared actor or binding, and each activation disposes it once',async t=>{
  const release=CharacterRack.prototype.dispose,closed=[]
  t.mock.method(CharacterRack.prototype,'dispose',function(){
    for(const actor of this.cache.values())closed.push(actor)
    return release.call(this)
  })
  let ready,finish,reads=0
  const started=new Promise(resolve=>{ready=resolve})
  const {p,ctx,host,bindings}=run(t,two,{read(id){
    if(id==='original'&&++reads===1)return new Promise(resolve=>{finish=resolve;ready()})
    return files[id]
  }})
  const stale=p.prepare()
  await started
  await p.hide()
  assert(!await stale)
  assert(await p.prepare())
  assert(await p.show())
  assert.equal(p.stats().actors,1)
  assert.equal(p.stats().renderCalls,2)
  assert.equal(reads,2)
  const screen=ctx.bytes.slice()
  finish(new Uint8Array(1))
  await Promise.resolve()
  await p.hide()
  assert.equal(closed.length,1)
  assert.throws(()=>closed[0].frame(),/Disposed/)
  assert(Object.values(p.stats().quality.memory).every(n=>!n))
  host.advance(1000)
  ctx.bytes.fill(0)
  assert(await p.show())
  assert.deepEqual(ctx.bytes,screen)
  assert.deepEqual(bindings,[2,3])
  assert.equal(reads,3)
  await p.dispose()
  await p.dispose()
  assert.equal(closed.length,2)
  assert.notEqual(closed[0],closed[1])
  assert.throws(()=>closed[1].frame(),/Disposed/)
})
