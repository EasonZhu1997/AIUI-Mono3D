// node --expose-gc tools/host-resource-soak.mjs
// Bounded Node regression. These OPFS snapshots model a previously saved
// Gym track; physical storage and long hardware sessions are separate gates.
import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import {setImmediate as drain} from 'node:timers/promises'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {AssetLoader,AssetSlot} from '../lib/assets.js'
import {opfsStore} from '../lib/asset-io.js'
import {createResourceLifecycle} from '../lib/host-capabilities.js'

if(!global.gc)throw Error('Run with --expose-gc')
const {meta,pack}=gymAssets(),{manifest,version}=meta
const jog=manifest.assets.find(a=>a.id==='jog')
const pins=jog.chunks.map(p=>p.sha256)
const dir={
  keys:()=>pins.values(),
  getFileHandle(key,{create}){
    assert(!create)
    const bytes=pack.chunks.get(key)
    return {getFile:()=>({size:bytes.length,arrayBuffer:()=>Uint8Array.from(bytes).buffer})}
  }
}
const storage={getDirectory:()=>({getDirectoryHandle:()=>dir})}
const read=p=>pack.chunks.get(p.sha256)
const signal=new AbortController().signal
const doc=new EventTarget()
const MiB=1024*1024
const limits={heapUsed:4*MiB,arrayBuffers:MiB,rss:64*MiB}

async function batch(){
  const store=opfsStore(storage,{maxBytes:jog.bytes})
  const disk=new AssetLoader(manifest,{version,store,read:assert.fail})
  const ram=new AssetLoader(manifest,{version,read})
  const slot=new AssetSlot(null)
  const life=createResourceLifecycle([slot,ram,disk,store],{events:{document:doc}})
  let cacheBytes,usage
  for(let step=0;step<100;step++){
    await life.show()
    const stale=slot.select(ram,'boxing',{signal})
    const next=slot.select(ram,'jog',{signal})
    await assert.rejects(stale,{name:'AbortError'})
    const current=await next
    assert.equal(ram.resourceStats().cacheBytes,jog.bytes)
    if(step%2)await life.pressure()
    else await life.hide()
    cacheBytes=ram.resourceStats().cacheBytes
    assert.equal(cacheBytes,0)
    assert.equal(slot.current,current)
    assert.equal(slot.loading,null)
    assert.equal(slot.pending,null)
    assert.equal(slot.selection,null)
    assert.equal(getEventListeners(signal,'abort').length,0)
    usage=await store.usage()
    assert.equal(usage,jog.bytes)
    assert.deepEqual(await disk.load('jog',{offline:true}),current)
    for(const loader of [ram,disk]){
      const {active,queued,jobs,loads,bytes}=loader.resourceStats()
      assert.deepEqual([active,queued,jobs,loads,bytes],[0,0,0,0,0])
    }
  }
  await life.dispose()
  assert.equal(slot.current,null)
  assert.equal(getEventListeners(doc,'visibilitychange').length,0)
  assert.equal(ram.resourceStats().cacheBytes,0)
  assert.equal(disk.stats.requests,0)
  assert.equal(disk.stats.hits,100*pins.length)
  assert.equal(ram.stats.requests,100*pins.length)
  assert.equal(ram.stats.writes,100*pins.length)
  return {cacheBytes,usage,loading:slot.loading,requests:ram.stats.requests,offlineHits:disk.stats.hits,
    offlineRequests:disk.stats.requests,cachePeak:ram.resourceStats().cachePeak}
}

async function sample(){
  await drain()
  for(let i=0;i<2;i++){global.gc();await drain()}
  return process.memoryUsage()
}

await batch()
const baseline=await sample(),samples=[]
for(let i=1;i<=10;i++)samples.push({cycles:i*100,...await batch(),...await sample()})
const delta={}
for(const key in limits)delta[key]=Math.max(...samples.map(s=>s[key]))-baseline[key]
console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,
  cycles:1000,warmup:100,baseline,samples,peakGrowth:delta,limits},null,2))
for(const key in limits)assert(delta[key]<limits[key],key+' growth exceeds local budget')
