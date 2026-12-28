import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {plane} from '../playback-fixtures.mjs'
import {mount,retained} from '../gym-present/demand.mjs'
import {gymAssets} from '../../examples/characters/misa-gym/source.mjs'
import {scanout} from '../../examples/scanout.js'
import {mountPage} from './verify.mjs'

const slot={...retained,synchronous:false}
const bytes=480*352*4
const load=path=>readFileSync(new URL('../../'+path,import.meta.url))
test('asynchronous Gym uploads never change while an older image is still held',async()=>{
  const {gym,host,ctx}=mount(gymAssets(),slot,{layer:{clip:'rope',asset:'original'},cycleBytes:16*1024*1024})
  const deferred=[]
  ctx.putImageData=image=>deferred.push([image,Buffer.from(image.data)])
  try{
    assert(await gym.show())
    for(let i=0;i<48;i++){
      host.wake()
      if(i===32)gym.invalidate()
      if(deferred.length===5){
        const [prev,pixels]=deferred.shift()
        assert(pixels.equals(Buffer.from(prev.data)))
      }
    }
    assert(gym.report().cycle.hits>0)
    for(const [prev,pixels] of deferred)assert(pixels.equals(Buffer.from(prev.data)))
  }finally{await gym.dispose()}
})

test('scanout protects asynchronous uploads and never reuses an in-flight synchronous image',()=>{
  for(const flags of [slot,{...retained,host:{bindContext:()=>({capabilities:{synchronous:false}})}}]){
    const ctx=plane(),seen=[]
    ctx.putImageData=image=>seen.push([image,Buffer.from(image.data)])
    const d=scanout(ctx,flags,40),frame=new Uint8Array(bytes)
    for(let k=1;k<=4;k++)assert(d.write(frame.fill(k),true))
    for(const [prev,pixels] of seen)assert(pixels.equals(Buffer.from(prev.data)))
  }
  const ctx=plane(),d=scanout(ctx,retained,40)
  let nested=false
  ctx.putImageData=image=>{
    if(nested)return
    nested=true
    assert(d.write(new Uint8Array(bytes).fill(7),false))
    assert.equal(image.data[0],13)
  }
  assert.equal(d.write(new Uint8Array(bytes).fill(13),false),false)
  assert.equal(ctx.flushes,1)
})

test('recording without a canceller ignores late pulses across hide, re-open and unload',async()=>{
  const spec={page:load('recording.ink').toString(),kernel:load('assets/mono3d.wasm')}
  const {app,host,ctx,log}=await mountPage(spec,true)
  const stale=host.raf
  app.onHide()
  assert.equal(host.raf,stale)
  assert.equal(app.running,false)
  // The host can queue another request before returning the cancelled generation.
  host.raf=null
  const open=app.open.bind(app)
  let pending
  app.open=()=>{pending=open()}
  app.onShow()
  await pending
  const current=host.raf
  stale()
  assert.equal(host.raf,current)
  host.pulse(3000)
  assert.equal(ctx.flushes,1)
  const retired=host.raf
  app.onUnload()
  retired()
  assert.equal(ctx.flushes,1)
  assert.equal(log.filter(s=>s==='MONO3D interrupted').length,2)
})

test('recording cannot flush a frame hidden by its own live getter',async()=>{
  const {app,ctx,host}=await mountPage({page:load('recording.ink').toString(),kernel:load('assets/mono3d.wasm')})
  const events=[],put=ctx.putImageData
  ctx.putImageData=function(...a){events.push('put');put.apply(this,a)}
  Object.defineProperty(ctx,'flush',{configurable:true,get(){
    events.push('lookup')
    app.onHide()
    return function(){events.push('stale')}
  }})
  host.pulse(3000)
  assert.deepEqual(events,['put','lookup'])
  assert(!host.raf)
  Object.defineProperty(ctx,'flush',{value(){assert.equal(this,ctx);events.push('current')}})
  const ready=app.open.bind(app)
  let next
  app.open=()=>{next=ready()}
  app.onShow()
  await next
  host.pulse(6000)
  assert.deepEqual(events,['put','lookup','put','current'])
  app.onUnload()
  assert(!host.raf)
})
