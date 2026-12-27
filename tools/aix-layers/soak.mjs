// Bounded Node lifecycle exercise. Run normally and separately --expose-gc.
// The browser restart suite checks physical browser OPFS. This test uses a
// read-only directory fixture for deterministic per-cycle disk accounting.
import assert from 'node:assert/strict'
import {setImmediate as drain,setTimeout as idle} from 'node:timers/promises'
import {createGym} from '../../examples/characters/misa-gym/gym.js'
import {Clock,plane} from '../playback-fixtures.mjs'
import {clientPins,planFor} from './catalog.mjs'
import {actionBank} from './runtime.js'
import {actionSource} from './source.js'

const [scope='all',...extra]=process.argv.slice(2)
if(extra.length||!['all','gym','tables'].includes(scope))throw Error('soak.mjs [all|gym|tables]')
const names=['Misa-360','Misa-eye-v3-R2','Misa-TaiChi','Misa-Gym']
const plans=names.filter(name=>scope==='all'||(name==='Misa-Gym')===(scope==='gym')).map(planFor)
const ledgers=plans.map(plan=>({profile:plan.profile,requests:0,cachePeak:0,activePeak:0,hidden:0,cancelled:0,
  maxAfterPressure:{cacheBytes:0,bytes:0,jobs:0,waiting:0,loads:0,active:0,queued:0,loading:0}}))
const batchSize=100,batches=10,MiB=1024*1024
// Same post-GC budgets as tools/host-resource-soak.mjs plus external.
// Normal GC can retain reusable allocation space between collections.
const limits=global.gc?
  {heapUsed:4*MiB,arrayBuffers:MiB,external:4*MiB,rss:64*MiB}:
  {heapUsed:32*MiB,arrayBuffers:48*MiB,external:48*MiB,rss:96*MiB}

function open(plan,options){
  const {clips,core,kind,name,meta,pack}=plan
  if(kind==='gym'){
    const host=new Clock(),source=actionSource(options)
    const gym=createGym(plane(),{host,meta,read:id=>core[id+'.wasm'],assets:source.assets})
    return {
      start:()=>gym.show(),select:i=>gym.select(i,0),usage:source.usage,
      stats:()=>({...gym.report().assets,...source.stats(),loading:gym.status().loading,
        activeBytes:gym.status().sport?clips[gym.status().sport].frames*1344:0}),
      async pressure(){
        await Promise.all([gym.hide(),source.pressure()])
        assert(!host.timer&&!host.raf)
        assert.equal(gym.report().characters,1)
      },
      resume:()=>gym.show(),
      async dispose(){
        await Promise.all([gym.dispose(),source.dispose()])
        assert(!host.timer&&!host.raf)
        assert.equal(gym.report().characters,0)
        assert.equal(source.stats().cacheBytes,0)
      }
    }
  }
  const wasm=new WebAssembly.Instance(new WebAssembly.Module(core[name])).exports
  wasm.init()
  return actionBank(wasm,clientPins({...pack.manifest,kind,clips}),options)
}

function clean(stats,{maxAfterPressure:peak}){
  const loading=!!(stats.loading||stats.slot?.loading||stats.slot?.pending||stats.opening)
  for(const key in peak){
    const n=key==='loading'?Number(loading):stats[key]
    peak[key]=Math.max(peak[key],n)
    assert.equal(n,0,key)
  }
}

function snapshots(pack){
  const table=new Map(pack.manifest.assets[0].chunks.map(p=>[p.sha256,pack.chunks.get(p.sha256)]))
  const dir={
    keys:()=>table.keys(),
    getFileHandle(hash,{create}){
      assert(!create)
      const data=table.get(hash)
      return {getFile:()=>({size:data.length,arrayBuffer:()=>Uint8Array.from(data).buffer})}
    }
  }
  return {getDirectory:()=>({getDirectoryHandle:()=>dir})}
}

async function batch(){
  let diskBytes=0,offlineHits=0
  for(const [i,plan] of plans.entries()){
    const {pack,clips}=plan,ledger=ledgers[i]
    const ram=open(plan,{storage:null,read:p=>pack.chunks.get(p.sha256)})
    const disk=open(plan,{storage:snapshots(pack),offline:true,read:assert.fail})
    await ram.start?.()
    await disk.start?.()
    for(let step=0;step<batchSize;step++){
      const index=1+step%(clips.length-1)
      if(step%10===0){
        const stale=ram.select(index)
        const released=ram.pressure()
        if(plan.kind==='gym')assert.equal(await stale,false)
        else await assert.rejects(stale,{name:'AbortError'})
        await released
        clean(ram.stats(),ledger)
        await ram.resume?.()
        ledger.cancelled++
      }
      assert(await ram.select(index))
      const state=ram.stats()
      assert(state.activeBytes>0&&state.activeBytes<=201600)
      assert(state.cacheBytes>=0&&state.cacheBytes<=201600)
      assert.equal(await ram.usage(),state.cacheBytes)
      ledger.activePeak=Math.max(ledger.activePeak,state.activeBytes)
      ledger.cachePeak=Math.max(ledger.cachePeak,state.cachePeak)
      await ram.pressure()
      clean(ram.stats(),ledger)
      assert.equal(await ram.usage(),0)
      ledger.hidden++
      await ram.resume?.()
      // Leave the selected track. Reselecting an already active table is
      // an intentional fast path and would not exercise the cache.
      if(step)assert(await disk.select(0))
      assert(await disk.select(1))
      assert.equal(await disk.usage(),pack.manifest.assets[0].bytes)
      await disk.pressure()
      clean(disk.stats(),ledger)
      await disk.resume?.()
    }
    assert.equal(disk.stats().requests,0)
    assert.equal(disk.stats().hits,batchSize*pack.manifest.assets[0].chunks.length)
    offlineHits+=disk.stats().hits
    diskBytes+=await disk.usage()
    ledger.requests+=ram.stats().requests
    for(const api of [ram,disk]){
      await api.dispose()
      if(plan.kind!=='gym'){
        clean(api.stats(),ledger)
        assert.equal(api.stats().activeBytes,0)
      }
    }
  }
  return {diskBytes,offlineHits}
}

async function sample(){
  await drain()
  if(global.gc)for(let i=0;i<2;i++){global.gc();await drain()}
  return process.memoryUsage()
}

const started=performance.now()
await batch()
const baseline=await sample(),samples=[]
for(const ledger of ledgers)ledger.hidden=ledger.requests=ledger.cancelled=0
for(let i=1;i<=batches;i++)samples.push({perProfile:i*batchSize,...await batch(),...await sample()})
await idle(250)
const settled=await sample(),growth={}
for(const key in limits)growth[key]=Math.max(settled[key],...samples.map(s=>s[key]))-baseline[key]
console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,scope,forced:!!global.gc,
  elapsedMs:performance.now()-started,warmupPerProfile:batchSize,baseline,samples,settled,ledgers,limits,growth},null,2))
for(const key in limits)assert(growth[key]<limits[key],key+' growth exceeds local budget')
