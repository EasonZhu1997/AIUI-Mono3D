// Run alone with node tools/assets-handoff-bench.mjs. Uses local Git objects
// only. Alternate AB / BA pairs with exact byte and I/O assertions.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import {assetFixture,assetVolume} from './assets-handoff-fixture.mjs'

const base='5c9950b933758e82e93ead224fefc6e538f344e8'
const f=assetFixture(192*1024),pairs=6
const slowMs=20,switchMs=5,transferMs=12,legacy=8
// Requests, actual commits, file reads and SHA-256 calls including the
// final whole-asset checks. Timing is descriptive, never an assertion.
const expectedCounts={
  cold:[[2,2,4,11],[2,2,2,7]],
  offline:[[0,0,4,10],[0,0,2,4]],
  oversize:[[2,0,legacy,legacy+3],[2,0,0,3]],
  switch:[[3,3,0,6],[2,2,0,5]],
  delayed:[[3,3,0,6],[2,2,0,5]],
  slow:[[3,3,0,6],[2,2,0,5]]
}
const directory=mkdtempSync(join(tmpdir(),'mono3d-asset-ab-'))
async function source(before){
  const modules={}
  for(const name of ['asset-io.js','assets.js']){
    const file=join(directory,name)
    if(before)writeFileSync(file,execFileSync('git',['show',base+':lib/'+name],{
      cwd:new URL('..',import.meta.url),env:{...process.env,GIT_NO_LAZY_FETCH:'1'}
    }))
    Object.assign(modules,await import(before?pathToFileURL(file):new URL('../lib/'+name,import.meta.url)))
  }
  return modules
}

async function sample({AssetLoader,AssetSlot,opfsStore,sha256},mode){
  const {version,manifest,key,shared,size,first,next}=f
  const disk=assetVolume(),gate=Promise.withResolvers(),started=Promise.withResolvers()
  const slow=mode==='slow',delayed=mode==='delayed',switching=mode==='switch'||slow||delayed
  const offline=mode==='offline',oversize=mode==='oversize'
  let hashes=0,requests=0,writes=0,received=0,attempts=0
  const digest=bytes=>{hashes++;return sha256(bytes)}
  const store=switching?{
    get:hash=>disk.files.get(hash),
    async put(hash,data){
      attempts++
      if(hash===key&&(!slow||attempts===1)){started.resolve();await gate.promise}
      disk.files.set(hash,Uint8Array.from(data))
      writes++
    }
  }:opfsStore(disk.storage,{digest,maxChunkBytes:size,maxBytes:oversize?size-1:first.length})
  if(offline)for(const [hash,data] of f.chunks)if(hash!==f.other)disk.files.set(hash,data)
  if(oversize)for(let i=0;i<legacy;i++){
    const bytes=new Uint8Array(size).fill(i)
    disk.files.set(await sha256(bytes),bytes)
  }
  const open=()=>new AssetLoader(manifest,{version,store,digest,shareVerified:true,
    concurrency:1,maxBytes:first.length,maxChunkBytes:size,retries:0,read:p=>{
      assert(!offline)
      requests++;received+=p.bytes
      return delayed?delay(transferMs,f.read(p)):f.read(p)
    }})
  const loader=open(),peer=offline?open():null,slot=new AssetSlot(null)
  const start=performance.now()
  let expected=first,output,release,second
  if(switching){
    const stale=assert.rejects(slot.select(loader,'first'),{name:'AbortError'})
    await started.promise
    release=delay(slow?slowMs:switchMs).then(gate.resolve)
    const current=slot.select(loader,'next')
    await stale
    output=await current
    expected=next
  }else if(offline){
    const pending=Promise.all([loader,peer].map(io=>io.load('first',{offline:true})))
    assert.equal(loader.reserved+peer.reserved,2*first.length)
    const pair=await pending
    output=pair[0]
    second=pair[1]
  }else output=await loader.load('first')
  const ms=performance.now()-start
  if(switching){
    // A slow abandoned write may finish after the new asset is ready.
    await release
    assert.equal(writes,attempts)
    assert.equal(slot.generation,1)
    assert.deepEqual(disk.files.get(key),shared)
  }
  if(offline){
    assert.deepEqual(second,first)
    assert.notEqual(output.buffer,second.buffer)
  }
  assert.deepEqual(output,expected)
  assert.equal(disk.files.size,oversize?legacy:2)
  assert.equal(loader.stats.skipped,oversize?2:0)
  const peak=loader.stats.peakBytes+(peer?.stats.peakBytes??0)
  for(const io of [loader,peer].filter(Boolean)){
    const state=io.resourceStats()
    for(const k of ['bytes','active','jobs','loads','queued'])assert.equal(state[k],0,k)
    assert.equal(state.peak,first.length)
    assert.equal(io.stats.peakActive,1)
    assert.equal(io.stats.invalid+io.stats.storageErrors,0)
    await io.dispose()
  }
  slot.dispose()
  await store.dispose?.()
  return {ms,requests,received,writes:switching?writes:disk.counters.commits,
    fileReads:disk.counters.reads,hashes,assemblyPeak:peak}
}

try{
  writeFileSync(join(directory,'package.json'),'{"type":"module"}')
  const api={before:await source(true),after:await source(false)}
  const rows=[]
  for(const mode of Object.keys(expectedCounts)){
    const results={before:[],after:[]}
    for(let i=-1;i<pairs;i++){
      for(const side of i%2?['after','before']:['before','after']){
        const value=await sample(api[side],mode)
        if(i>=0)results[side].push(value)
      }
    }
    for(const [side,values] of Object.entries(results)){
      const counts=values.map(({ms,...rest})=>rest)
      for(const count of counts)assert.deepEqual(count,counts[0])
      const {requests,received,writes,fileReads,hashes}=counts[0]
      assert.equal(received,requests*f.size)
      assert.deepEqual([requests,writes,fileReads,hashes],expectedCounts[mode][Number(side==='after')])
      const times=values.map(v=>v.ms).sort((a,b)=>a-b)
      const medianMs=+(0.5*(times[pairs/2-1]+times[pairs/2])).toFixed(3)
      rows.push({mode,side,medianMs,...counts[0]})
    }
  }
  console.log(JSON.stringify({base,node:process.version,platform:process.platform,arch:process.arch,
    pairs,warmupPairs:1,chunkBytes:f.size,concurrencyPerLoader:1,legacy,switchMs,slowMs,transferMs,rows},null,2))
}finally{rmSync(directory,{recursive:true,force:true})}
