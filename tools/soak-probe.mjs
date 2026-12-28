// Private measurement process for tooling-soak.test.mjs. Only the negative
// control keeps strong references to the completed, offline selections.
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
const leak=process.argv[2]==='--retain-selected'
const held=[],observations=[]
assert.equal(typeof global.gc,'function','Run with --expose-gc')

async function round(row,watch){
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
  watch.owners.push(new WeakRef(player),new WeakRef(host),new WeakRef(cache))
  watch.planes.push(new WeakRef(state.rgba.buffer),new WeakRef(state.depth.buffer))
  for(let i=1;i<1000;i++){
    if(i===500||i===950){
      watch.snapshots.push(new WeakRef(cache.front.rgba.buffer))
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
  const raster=cache.stats()
  row.frames=draws
  row.hits=raster.hits
  row.raster={peak:raster.peak,bytes:raster.bytes,tables:cache.tables.size,disposed:raster.disposed}
  assert.equal(raster.disposed,true)
  assert.equal(row.raster.bytes,0)
  assert.equal(row.raster.tables,0)
  assert.equal(cache.front,null)
  // A built-in asset bypasses the cache. Exercise both paths, and keep a
  // reference to the owned store so dispose cannot hide retained bytes.
  await selections({builtin:{a:payload}},row,watch)
  await selections({read:async()=>new Uint8Array(payload)},row,watch)
  row.cacheBytesAfterDispose=row.raster.bytes+row.builtin.bytes+row.cached.bytes
}

async function selections(source,row,watch){
  const loader=new AssetLoader(manifest,{version:'soak',...source,maxBytes:payload.length})
  const store=loader.store
  const slot=new AssetSlot(null)
  watch.owners.push(new WeakRef(loader),new WeakRef(store),new WeakRef(slot))
  const expected=source.builtin?0:payload.length
  if(expected){
    await slot.select(loader,'a')
    row.cachePrimeSelects++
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
    row.cancels++
    const selected=await slot.select(loader,'a',{offline:true})
    assert.deepEqual(Buffer.from(selected),payload)
    row.offlineSelects++
    watch.selections.push(new WeakRef(selected.buffer))
    if(leak&&!row.warmup)held.push(selected)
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
  row.refillSelects++
  const refilled=store.stats().bytes
  assert.equal(refilled,expected)
  slot.dispose()
  await loader.dispose()
  // The loader has dropped its store. Read the original store directly.
  const {bytes}=store.stats(),reserved=loader.resourceStats().bytes
  const pending=loader.jobs.size+loader.loads.size+loader.queue.length+loader.active
  row[source.builtin?'builtin':'cached']={refilled,bytes,reserved,pending}
  assert.equal(bytes,0)
  assert.equal(reserved,0)
  assert.equal(slot.current,null)
  assert.equal(slot.disposed,true)
  assert.equal(pending,0)
  assert.equal(loader.builtin.size,0)
}

function memory(){
  const {heapUsed,arrayBuffers}=process.memoryUsage()
  return {heapUsed,arrayBuffers,ms:performance.now()}
}
async function retained(){
  await setImmediate()
  const before=memory()
  global.gc()
  return {before,first:memory()}
}
async function rounds(count,warmup){
  const cohorts=[]
  for(let i=1;i<=count;i++){
    const row={round:i,warmup,cancels:0,offlineSelects:0,cachePrimeSelects:0,refillSelects:0}
    const watch={owners:[],planes:[],snapshots:[],selections:[]}
    observations.push(row)
    cohorts.push({row,watch})
    await round(row,watch)
    row.memory=memory()
  }
  const boundary=await retained()
  // Dereferencing before the first reading would pin the targets until the
  // end of the current job. Report surviving samples, never infer total bytes
  // from them or force another collection to make them disappear.
  for(const {row,watch} of cohorts){
    row.refs={}
    for(const [kind,refs] of Object.entries(watch))
      row.refs[kind]={tracked:refs.length,live:refs.filter(ref=>ref.deref()!==undefined).length}
  }
  await setImmediate()
  return {...boundary,idle:memory()}
}

let summary
try{
  const initial=await rounds(5,true)
  const final=await rounds(100,false)
  const start=initial.first,end=final.first
  const growth={heapUsed:end.heapUsed-start.heapUsed,arrayBuffers:end.arrayBuffers-start.arrayBuffers}
  const rows=observations.filter(row=>!row.warmup)
  const sum=key=>rows.reduce((n,row)=>n+row[key],0)
  summary={node:process.version,v8:process.versions.v8,platform:process.platform,arch:process.arch,
    gc:!!global.gc,synchronousSweep:process.execArgv.includes('--no-concurrent-array-buffer-sweeping'),
    warmup:observations.length-rows.length,rounds:rows.length,frames:sum('frames'),hits:sum('hits'),
    cancels:sum('cancels'),offlineSelects:sum('offlineSelects'),
    cachePrimeSelects:sum('cachePrimeSelects'),refillSelects:sum('refillSelects'),
    cacheBytesAfterDispose:Math.max(...rows.map(row=>row.cacheBytesAfterDispose)),
    leak,heldBytes:held.reduce((n,bytes)=>n+bytes.byteLength,0),start,end,growth,initial,final}
}finally{
  // A lifecycle assertion may fail partway through a round.
  console.log(JSON.stringify({summary,observations}))
}
