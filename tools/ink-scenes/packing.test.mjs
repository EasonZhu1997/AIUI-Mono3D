import assert from 'node:assert/strict'
import test from 'node:test'
import {inflateSync} from 'fflate'
import {change,inspectPage,limit,pack,unpack} from './codec.mjs'
import {source,eyeSlice} from './sources.mjs'
import {mountPage} from './verify.mjs'

test('debug encoding preserves signed words, all octets and padding, including overflow',()=>{
  const src=Buffer.from(Array.from({length:4*648},(_,i)=>(i*i*12+i)&255))
  for(const mode of [0,1,2,3])for(const group of [1,2,648]){
    const encoded=pack(src,648,group,mode)
    assert(!/["<\\]/.test(encoded[0]))
    assert(src.equals(unpack(encoded,inflateSync)))
    assert(src.equals(unpack(pack(src,648,group,mode,true),inflateSync)))
    const corrupt=(i,x)=>{const copy=encoded.slice();copy[i]=x;return ()=>unpack(copy,inflateSync)}
    assert.throws(corrupt(0,' '+encoded[0].slice(1)),/encoding/)
    assert.throws(corrupt(0,encoded[0].slice(2)),/wire/)
    assert.throws(corrupt(3,encoded[3]^1),/data/)
    assert.throws(corrupt(5,-1),/layout/)
    assert.throws(corrupt(2,src.length*2),/length/)
  }
  assert.throws(()=>pack(src,648,-1),/layout/)
})

test('strict byte limit, unsupported actions, templates and imports fail closed',async()=>{
  const page='<script def>{}</script><script setup>export default {}</script>'
  const boundary=page.padEnd(limit)
  assert.equal(inspectPage(boundary).size,limit)
  assert.throws(()=>inspectPage(boundary+' '),/128 KiB/)
  assert.throws(()=>inspectPage(boundary.slice(0,-1)+'绳'),/128 KiB/)
  assert.throws(()=>inspectPage(page+'<image src="/assets/icon.png"/>'),/offline/)
  assert.throws(()=>inspectPage(page.replace('export','import "other"; export')))
  for(const action of ['gym-taichi','gym-rope-2x','gym-local-boxing','eye-auto','../gym-rope'])
    await assert.rejects(source(action),/No equivalent/)
  for(const [name,options] of [['gym-boxing',{uncached:true}],['eye-b',{trace:true}],
    ['recording',{double:true}],['gym-rope',{full:true}]])
    await assert.rejects(source(name,options),/No equivalent/)
  assert.throws(()=>eyeSlice('auto'),/Unsupported/)
  assert.throws(()=>change('aab','a','x'),/boundary/)
  assert.throws(()=>change('aab','c','x'),/boundary/)
})

test('native boxing survives missing digest and abort APIs, absent clips and actors cannot use padding',async()=>{
  const spec=await source('gym-boxing')
  inspectPage(spec.page,'boxing')
  const {app,ctx}=await mountPage(spec,true)
  try{
    const g=app.gym,screen=ctx.bytes.slice()
    assert.equal(g.status().sport,1)
    assert.equal(g.status().model,2)
    assert.equal(g.report().assets,null)
    for(const [sport,model] of [[1,0],[2,2],[3,2],[0,2]]){
      assert.equal(await g.select(sport,model),false)
      assert(g.status().error)
      assert.equal(g.status().sport,1)
      assert.equal(g.status().model,2)
      assert.deepEqual(ctx.bytes,screen)
    }
    assert(await g.select(1,2))
    assert.equal(g.status().error,false)
  }finally{app.onUnload()}
})

test('optional double buffers alternate and tracing never reports a layer or a hidden interval',async()=>{
  const spec=await source('gym-rope',{trace:true,uncached:true,double:true})
  inspectPage(spec.page,'rope')
  const {app,ctx,host,log}=await mountPage(spec)
  const seen=[],put=ctx.putImageData
  ctx.putImageData=(image,...rest)=>{seen.push(image.data.buffer);put(image,...rest)}
  try{
    for(let i=0;i<224;i++)host.wake()
    assert.equal(new Set(seen).size,2)
    assert(seen.slice(1).every((buffer,i)=>buffer!==seen[i]))
    const entries=()=>log.filter(x=>x.startsWith('MONO3D sample ')).map(s=>JSON.parse(s.slice(14)))
    const [r]=entries()
    assert.equal(r.layerFps,null)
    assert.equal(r.deviceCpu,null)
    assert.equal(r.submits,r.puts)
    assert.equal(r.submits,r.changes+1)
    assert.equal(r.submits,r.gapCount+1)
    assert.equal(r.putBytes,r.puts*480*352*4)
    assert.equal(app.gym.report().cycle,undefined)
    app.onHide()
    host.nowMs+=7000
    app.onShow()
    for(let i=0;i<224;i++)host.wake()
    assert.equal(entries().length,2)
    assert(entries()[1].longestMs<30)
  }finally{app.onUnload()}
})

test('recording restarts an interrupted session exactly once and retires stale callbacks',async()=>{
  const {app,ctx,host,log}=await mountPage(await source('recording'))
  host.pulse(3000)
  assert.equal(ctx.flushes,1)
  const stale=host.raf
  app.onHide()
  assert.equal(host.raf,null)
  const open=app.open.bind(app),pending=[]
  app.open=()=>{pending.push(open())}
  app.onShow()
  app.onShow()
  await Promise.all(pending)
  assert(host.raf)
  const current=host.raf
  stale()
  assert.equal(host.raf,current)
  host.pulse(5900)
  assert.equal(ctx.flushes,1)
  host.pulse(6000)
  assert.equal(ctx.flushes,2)
  app.onUnload()
  current()
  assert.equal(host.raf,null)
  assert.equal(log.filter(s=>s==='MONO3D ready').length,2)
  assert.equal(log.filter(s=>s==='MONO3D interrupted').length,2)
  assert(!log.some(s=>s.startsWith('MONO3D {')))
})

test('single-action eye pages keep the timed scheduler but never consume the playlist checkpoint',async()=>{
  for(const name of ['eye-stock','eye-r2','eye-b']){
    const spec=await source(name)
    const {size}=inspectPage(spec.page,name)
    assert(size<=limit)
    let reads=0
    const {app,host}=await mountPage(spec,false,{storage:{getStorageSync(){reads++}}})
    try{
      assert.equal(app.loop.stats().hz,44)
      assert.equal(reads,0)
      assert.equal(app.loop.stats().errors,0)
      assert.equal(app.yaw,Math.PI/2)
      app.onHide()
      assert(!host.raf&&!host.timer)
      app.onShow()
      host.wake()
      assert.equal(app.loop.stats().errors,0)
    }finally{app.onUnload()}
    assert(!host.timer&&!host.raf)
  }
})
