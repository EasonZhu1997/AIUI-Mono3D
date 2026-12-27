import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate} from 'node:timers/promises'
import {createPlayback} from '../lib/playback.js'
import {RasterCache} from '../lib/raster-cache.js'
import {AssetSlot,AssetLoader} from '../lib/assets.js'
import {buildAssets} from './assets.mjs'
import {Clock} from './playback-fixtures.mjs'

const limit=64*1024
const keys=Array.from({length:16},(_,i)=>new Uint8Array([i]))
const clip={count:keys.length,fps:40,poseKey:row=>keys[row]}
const payload=Buffer.alloc(1024,17)
const {manifest}=buildAssets({version:'soak',assets:{a:payload}})

async function round(){
  const host=new Clock(),cache=new RasterCache({limit})
  const state={width:16,rgba:new Uint32Array(256),depth:new Uint32Array(256),
    camera:[0,0,1],geometry:1,material:1,lighting:1,depthState:1,generation:1}
  let draws=0
  const player=createPlayback({host,hz:40,continuous:true,onReset:()=>cache.clear(),
    draw(frame){
      const {row}=frame
      state.rgba.fill(0)
      state.depth.fill(0)
      const result=cache.draw(frame,state,()=>{
        state.rgba.fill(row+1)
        state.depth.fill(256-row)
      })
      assert.equal(state.rgba[0],row+1)
      assert.equal(state.depth[255],256-row)
      assert.ok(cache.bytes<=limit)
      draws++
      return result
    }})
  player.play(clip)
  for(let i=1;i<1000;i++){
    if(i===500||i===950){
      if(i===500)cache.clear()
      else cache.pressure()
      assert.equal(cache.bytes,0)
    }
    host.wake()
  }
  assert.equal(draws,1000)
  assert.ok(cache.hits>0&&cache.peak>0&&cache.peak<=limit)
  const stale=host.timer.fn
  player.dispose()
  stale()
  assert.equal(draws,1000)
  assert.equal(host.timer,null)
  assert.equal(host.raf,null)
  assert.equal(cache.bytes,0)
  cache.dispose()
  assert.equal(cache.stats().disposed,true)
  assert.equal(cache.stats().bytes,0)
  // A built-in asset bypasses the cache. Exercise both paths, and keep a
  // reference to the owned store so dispose cannot hide retained bytes.
  for(const source of [{builtin:{a:payload}},{read:async()=>new Uint8Array(payload)}])await selections(source)
  return cache.hits
}

async function selections(source){
  const loader=new AssetLoader(manifest,{version:'soak',...source,maxBytes:payload.length})
  const store=loader.store
  const slot=new AssetSlot(null)
  const expected=source.builtin?0:payload.length
  if(expected){
    await slot.select(loader,'a')
    slot.reset()
  }
  assert.equal(loader.resourceStats().cacheBytes,expected)
  for(let i=0;i<16;i++){
    const task=slot.select(loader,'a',{offline:true})
    // Cancelling the subscriber cannot interrupt an already running native
    // digest. Its job can finish after the new selection on another worker.
    const inflight=Array.from(loader.jobs.values(),job=>job.promise)
    slot.cancel()
    await assert.rejects(task,{name:'AbortError'})
    const selected=await slot.select(loader,'a',{offline:true})
    assert.deepEqual(Buffer.from(selected),payload)
    slot.reset()
    await Promise.allSettled(inflight)
    assert.equal(slot.current,null)
    assert.equal(slot.pending,null)
    assert.equal(slot.loading,null)
    assert.equal(slot.selection,null)
    assert.equal(loader.loads.size,0)
    assert.equal(loader.reserved,0)
    assert.equal(loader.active,0)
    assert.equal(loader.jobs.size,0)
    assert.equal(loader.queue.length,0)
  }
  assert.equal(loader.stats.hits,source.builtin?0:16)
  await loader.pressure()
  assert.equal(loader.resourceStats().cacheBytes,0)
  assert.equal(store.stats().bytes,0)
  await slot.select(loader,'a')
  assert.equal(store.stats().bytes,expected)
  slot.dispose()
  await loader.dispose()
  assert.equal(store.stats().bytes,0)
  assert.equal(loader.resourceStats().bytes,0)
  assert.equal(slot.current,null)
  assert.equal(slot.disposed,true)
  assert.equal(loader.jobs.size+loader.loads.size+loader.queue.length+loader.active,0)
  assert.equal(loader.builtin.size,0)
}

async function retained(){
  await setImmediate()
  global.gc?.()
  const {heapUsed,arrayBuffers}=process.memoryUsage()
  return {heapUsed,arrayBuffers}
}
test('100,000 virtual frames release raster, scheduling and asset resources after repeated pressure',async t=>{
  for(let i=0;i<5;i++)await round()
  const start=await retained()
  let hits=0
  for(let i=0;i<100;i++)hits+=await round()
  const end=await retained()
  const growth={heapUsed:end.heapUsed-start.heapUsed,arrayBuffers:end.arrayBuffers-start.arrayBuffers}
  t.diagnostic(JSON.stringify({frames:100000,hits,rounds:100,cancels:3200,offlineSelects:3200,
    cachePrimeSelects:100,refillSelects:200,cacheBytesAfterDispose:0,
    gc:!!global.gc,start,end,growth}))
  // Check retained memory only after warm-up and explicit collections.
  // These broad budgets target leaks, not allocator noise or elapsed time.
  if(global.gc){
    assert.ok(growth.heapUsed<Math.max(4*1024*1024,start.heapUsed/2),'retained JavaScript heap')
    assert.ok(growth.arrayBuffers<2*1024*1024,'retained raster or asset buffers')
  }
})
