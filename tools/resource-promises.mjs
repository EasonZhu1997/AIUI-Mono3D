// Local A/B against the integrated 0.16.1 tree. Run separately so async_hooks
// and listener instrumentation cannot affect timing or the natural-GC trend.
// Run node tools/resource-promises.mjs MODE [--base 4255309]. Optionally
// repeat trends in reverse order with --expose-gc (collect only after idle).
import assert from 'node:assert/strict'
import {createHook} from 'node:async_hooks'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {getEventListeners} from 'node:events'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {availableParallelism,loadavg,tmpdir} from 'node:os'
import {join} from 'node:path'
import {setImmediate as drain,setTimeout as idle} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {misaPack,version} from '../examples/assets/misa.mjs'

const mode=process.argv[2]
assert(['timing','trace','trend-before','trend-after'].includes(mode))
// The original control is an experiment ID, not necessarily an ancestor
// of a release. The two MIT source fixtures keep the strict trace comparison
// reproducible in an archive or shallow checkout without contacting a remote.
const original='4255309bb8f91bfeb758620f9d3c328cdfaf527b'
const digests={
  'asset-io.js':'01dff651b62a25d60cd135b291194b34dda9eb5a4c5270e01b25dd667e3b8abc',
  'assets.js':'1034969df67dbdd0d56d453678ccbe244f9abc2bbd385074091b2a3c9b22001f'
}
const {values}=parseArgs({args:process.argv.slice(3),options:{base:{type:'string'}}})
const git=args=>execFileSync('git',args,
  {cwd:new URL('..',import.meta.url),env:{...process.env,GIT_NO_LAZY_FETCH:'1'}})
if(values.base!==undefined)assert(/^[a-f0-9]{7,40}$/i.test(values.base),'Expected a local commit id')
const base=!values.base||original.startsWith(values.base.toLowerCase())?original:
  git(['rev-parse','--verify',values.base+'^{commit}']).toString().trim()
if(!mode.startsWith('trend-'))assert.equal(global.gc,undefined)
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const {manifest,chunks}=misaPack()
const march=manifest.assets.find(a=>a.id==='March')
const keys=march.chunks.map(p=>p.sha256)
const read=part=>chunks.get(part.sha256)
const shaPerRound={reopen:15,hit:6,cold:11,web:16,switch:11,shared:12,pressure:11}
const temp=mkdtempSync(join(tmpdir(),'mono3d-promises-'))
const result={mode,base,control:base===original?'fixture':'git',node:process.version,platform:process.platform,arch:process.arch,
  cpus:availableParallelism(),load:loadavg(),manifest:hash(JSON.stringify(manifest)),modules:{},rows:[]}

async function modules(side){
  const api={},tree=side==='before'?pathToFileURL(temp+'/'):new URL('../lib/',import.meta.url)
  for(const name of ['asset-io.js','assets.js']){
    const path=new URL(name,tree)
    if(side==='before'){
      const data=base===original?readFileSync(new URL('./fixtures/resource-control/'+name+'.txt',import.meta.url)):
        git(['show',base+':lib/'+name])
      if(base===original)assert.equal(hash(data),digests[name],'Changed resource benchmark control: '+name)
      writeFileSync(path,data)
    }
    result.modules[side+'/'+name]=hash(readFileSync(path))
    Object.assign(api,await import(path))
  }
  return api
}

// Read-only OPFS host. Each reopen gets new handles and file snapshots.
// Both the OPFS adapter and the loader authenticate every chunk.
const snapshots={
  async getDirectory(){return {getDirectoryHandle:async()=>snapshots}},
  async getFileHandle(key,{create}){
    assert.equal(create,false)
    const bytes=chunks.get(key)
    return {getFile:async()=>({size:bytes.length,arrayBuffer:async()=>Uint8Array.from(bytes).buffer})}
  }
}

function watch(){
  const pending=new Set(),hashes=new Set()
  let created=0,abandoned=0,started=0,added=0,removed=0
  const proto=AbortSignal.prototype
  const add=proto.addEventListener,remove=proto.removeEventListener
  const descriptors=Object.getOwnPropertyDescriptors(proto)
  proto.addEventListener=function(...args){added++;return add.apply(this,args)}
  proto.removeEventListener=function(...args){removed++;return remove.apply(this,args)}
  const hook=createHook({
    init(id,type){
      if(type==='PROMISE'){created++;pending.add(id)}
      if(type==='HASHREQUEST'){started++;hashes.add(id)}
    },
    promiseResolve(id){pending.delete(id)},
    destroy(id){
      if(pending.delete(id))abandoned++
      hashes.delete(id)
    }
  }).enable()
  const signal=new AbortController().signal,noop=()=>{},before=created
  signal.addEventListener('abort',noop)
  signal.removeEventListener('abort',noop)
  result.listenerPairPromises=created-before
  return {
    totals:()=>({created,started,added,removed}),
    state:()=>({pending:pending.size,abandoned,hashes:hashes.size}),
    stop(){
      hook.disable()
      for(const name of ['addEventListener','removeEventListener']){
        if(descriptors[name])Object.defineProperty(proto,name,descriptors[name])
        else delete proto[name]
      }
    }
  }
}

function remaining(loader,slot,signal){
  return {active:loader.active,queued:loader.queue.length,jobs:loader.jobs.size,loads:loader.loads.size,
    reserved:loader.reserved,slot:Number(!!(slot.pending||slot.loading||slot.selection)),
    listeners:getEventListeners(signal,'abort').length}
}

async function session({AssetLoader,AssetSlot,opfsStore,webReader},name){
  const signal=new AbortController().signal,slot=new AssetSlot(null)
  const network=webReader('mock',{fetch:async url=>{
    const bytes=chunks.get(url.slice(5,69))
    return {status:200,arrayBuffer:async()=>Uint8Array.from(bytes).buffer}
  }})
  const fresh=name==='reopen'||name==='cold'||name==='web'
  const open=()=>new AssetLoader(manifest,name==='reopen'?
    {version,read:assert.fail,store:opfsStore(snapshots)}:{version,read:name==='web'?network:read})
  let loader=open()
  if(name==='hit')await loader.load('March')
  return async function batch(side,n,monitor,step){
    const totals={requests:0,receivedBytes:0,hits:0,shared:0,writes:0,invalid:0,storageErrors:0,skipped:0}
    function account(scale){
      for(const k in totals)totals[k]+=scale*loader.stats[k]
    }
    if(!fresh)account(-1)
    // Register the caller's await before opening the measurement window.
    if(monitor)await drain()
    const initial=monitor?.totals()
    const start=performance.now()
    for(let i=0;i<n;i++){
      if(fresh)loader=open()
      if(name==='reopen'||name==='hit'||name==='cold'||name==='web'){
        const offline=name==='reopen'||name==='hit'
        const bytes=await loader.load(name==='reopen'?'MarchJog':'March',{offline,signal})
        assert.equal(bytes.length,name==='reopen'?312200:march.bytes)
      }else{
        const stale=slot.select(loader,'Jog',{signal})
        const peer=name==='shared'?loader.load('March',{signal}):null
        const next=slot.select(loader,'March',{signal})
        await assert.rejects(stale,{name:'AbortError'})
        await next
        assert.equal(slot.current.byteLength,march.bytes)
        if(peer)assert.deepEqual(await peer,slot.current)
        slot.reset()
        if(name==='pressure')await loader.pressure()
        else for(const key of keys)await loader.store.remove(key)
      }
      if(fresh)account(1)
      if(mode!=='timing')assert(Object.values(remaining(loader,slot,signal)).every(v=>v===0))
    }
    const ms=performance.now()-start
    const counts=monitor?.totals()
    if(!fresh)account(1)
    const cached=name==='hit'||name==='reopen'
    assert.equal(totals.requests,cached?0:n*5)
    assert.equal(totals.receivedBytes,cached?0:n*march.bytes)
    assert.equal(totals.hits,cached?n*(name==='hit'?5:7):0)
    assert.equal(totals.writes,totals.requests)
    assert.equal(totals.invalid+totals.storageErrors+totals.skipped,0)
    assert.equal(totals.shared,name==='shared'?n*7:0)
    const cacheBytes=loader.resourceStats().cacheBytes
    assert.equal(cacheBytes,name==='hit'||name==='cold'||name==='web'?march.bytes:0)
    const row={side,name,n,step,ms,...totals,cacheBytes,peak:loader.stats.peakBytes,peakActive:loader.stats.peakActive}
    if(monitor){
      for(const k in counts)row[k]=(counts[k]-initial[k])/n
      assert.equal(row.added,row.removed)
      if(process.versions.node.startsWith('24.'))assert.equal(row.started,shaPerRound[name])
    }
    if(mode!=='timing'){
      await drain()
      await drain()
      Object.assign(row,remaining(loader,slot,signal),process.memoryUsage(),
        {resources:process.getActiveResourcesInfo()})
      assert(row.rss<512*1024*1024)
    }
    return row
  }
}

async function run(){
  writeFileSync(join(temp,'package.json'),'{"type":"module"}')
  if(mode.startsWith('trend-')){
    const side=mode.slice(6),batch=await session(await modules(side),'switch')
    for(let i=1;i<=10;i++)result.rows.push(await batch(side,500,null,i))
    await idle(1000)
    result.idle={...process.memoryUsage(),resources:process.getActiveResourcesInfo()}
    if(global.gc){
      for(let i=0;i<3;i++){global.gc();await drain()}
      result.collected=await batch(side,0,null,'collected')
    }
    return
  }
  const before=await modules('before'),after=await modules('after')
  for(const name in shaPerRound){
    const batches={before:await session(before,name),after:await session(after,name)}
    for(const side in batches)await batches[side](side,mode==='timing'?48:2)
    if(mode==='timing'){
      for(let pair=0;pair<16;pair++){
        const order=pair%2?['after','before']:['before','after']
        for(const side of order)result.rows.push(await batches[side](side,96,null,pair))
      }
    }else for(const side in batches){
      const monitor=watch()
      try{
        await drain()
        await drain()
        const initial=monitor.state()
        const long=name==='switch'
        for(let i=1;i<=(long?10:2);i++){
          const row=await batches[side](side,long?500:32,monitor,i)
          // Measure between batches at the same await depth.
          await drain()
          const state=monitor.state()
          Object.assign(row,state,{initial})
          assert.deepEqual(state,initial)
          result.rows.push(row)
        }
      }finally{monitor.stop()}
    }
    if(mode==='trace'){
      const rows=result.rows.filter(row=>row.name===name)
      const baseline=rows.filter(row=>row.side==='before')
      for(const row of rows.filter(row=>row.side==='after')){
        const reference=baseline[row.step-1]
        for(const key of ['requests','receivedBytes','hits','shared','writes','started','peak','peakActive','cacheBytes'])
          assert.equal(row[key],reference[key],name+' '+key)
        assert(row.created<reference.created,name+' promise allocations')
      }
    }
  }
}

try{
  await run()
  result.endLoad=loadavg()
  console.log(JSON.stringify(result))
}finally{rmSync(temp,{recursive:true,force:true})}
