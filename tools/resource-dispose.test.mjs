import test from 'node:test'
import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import {setImmediate as tick} from 'node:timers/promises'
import {AssetLoader} from '../lib/assets.js'
import {buildAssets} from './assets.mjs'

const version='close',data=Uint8Array.of(0,7,11)
const {manifest}=buildAssets({version,assets:{first:data}})

for(const fail of [false,true]){
  test('dispose called inside abort joins the same '+(fail?'rejected':'successful')+' store close',async()=>{
    const opened=Promise.withResolvers(),late=Promise.withResolvers(),close=Promise.withResolvers()
    const fault=Error('cache close failed')
    let nested,settled=false,signal,closes=0
    const io=new AssetLoader(manifest,{version,read(part){
      signal=part.signal
      signal.addEventListener('abort',()=>{
        nested=io.dispose()
        nested?.then(()=>{settled=true},()=>{settled=true})
      },{once:true})
      opened.resolve()
      return late.promise
    }})
    const original=io.store.dispose
    io.store.dispose=async()=>{
      closes++
      await original()
      await close.promise
    }
    const stale=assert.rejects(io.load('first'),{name:'AbortError'})
    await opened.promise
    const done=io.dispose()
    const outcome=fail?assert.rejects(done,error=>error===fault):done
    assert(signal.aborted)
    assert.equal(io.resourceStats().bytes,0)
    await stale
    await tick()
    assert(!settled)
    assert.equal(closes,1)
    if(fail)close.reject(fault)
    else close.resolve()
    await outcome
    late.reject(Error('late'))
    await tick()
    assert.equal(getEventListeners(signal,'abort').length,0)
    assert.equal(io.dispose(),done)
    assert.equal(nested,done)
    assert(settled)
    assert.equal(closes,1)
    assert.equal(io.resourceStats().jobs,0)
    await assert.rejects(io.load('first'),/disposed/)
  })
}
