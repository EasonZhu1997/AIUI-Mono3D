// Optional content-addressed byte loader. Keep manifests local and trusted.
// No entry point in the renderer imports this module.
import {memoryStore,sha256} from './asset-io.js'

function aborted(){
  const error=Error('asset load cancelled')
  error.name='AbortError'
  return error
}
function check(signal){
  if(signal?.aborted)throw aborted()
}
// Keep observing late rejections, but release our waiter even when the host
// ignores abort. A stale operation must not hold a slot or a queue permit.
function observeAsset(task,signal,resolve,reject,release){
  function finish(fn,value){
    if(!resolve)return
    // The observed promise may outlive this entire session. Do not keep
    // its former subscriber, cancellation signal or error graph attached.
    const done=release,source=signal
    resolve=reject=signal=release=null
    source?.removeEventListener('abort',stop)
    done?.()
    fn(value)
  }
  const stop=()=>finish(reject,aborted())
  signal?.addEventListener('abort',stop)
  Promise.resolve(task).then(value=>finish(resolve,value),error=>finish(reject,error))
  if(signal?.aborted)stop()
}
function untilAssetAbort(task,signal,release){
  return new Promise((resolve,reject)=>observeAsset(task,signal,resolve,reject,release))
}
// Raw bytes and primitive results have no pending work. Detach asynchronous
// host adapters so an ignored abort cannot hold the loader or a verified copy.
function adapterResult(value,signal){
  if(!signal||value==null||value instanceof Uint8Array||value instanceof ArrayBuffer||
     typeof value!=='object'&&typeof value!=='function')return value
  return untilAssetAbort(value,signal)
}
function size(n){
  return Number.isSafeInteger(n)&&n>0
}
function pin(item){
  if(!size(item?.bytes)||typeof item.sha256!=='string'||!/^[a-f0-9]{64}$/.test(item.sha256))
    throw RangeError('invalid asset pin')
  return {bytes:item.bytes,sha256:item.sha256}
}

// Copy the descriptors. A host mutating the JSON after construction must
// never change a request that has already passed validation.
function assetCatalog(manifest,version,maxChunkBytes){
  if(typeof version!=='string'||!version.trim()||manifest?.version!==version||manifest.format!==1)
    throw Error('asset manifest version mismatch')
  if(!Array.isArray(manifest.assets)||!manifest.assets.length)throw RangeError('empty manifest')
  const assets=new Map(),sizes=new Map()
  for(const item of manifest.assets){
    const asset=pin(item),{id,chunks}=item
    if(typeof id!=='string'||!id.trim()||assets.has(id)||!Array.isArray(chunks)||!chunks.length)
      throw RangeError('invalid or duplicate asset')
    let sum=0
    asset.chunks=chunks.map(chunk=>{
      const part=pin(chunk),old=sizes.get(part.sha256)
      if(part.bytes>maxChunkBytes||(old&&old!==part.bytes))throw RangeError('invalid chunk size')
      sizes.set(part.sha256,part.bytes)
      sum+=part.bytes
      return part
    })
    if(sum!==asset.bytes)throw RangeError('invalid asset length')
    assets.set(id,asset)
  }
  return assets
}

// Subscribe independently. The last subscriber cancels queued or active I/O.
function subscribe(job,signal){
  job.users++
  return untilAssetAbort(job.promise,signal,()=>{
    job.users--
    if(!job.users&&!job.settled)job.cancel()
  })
}

export class AssetLoader {
  constructor(manifest,{version,read,digest=sha256,store,builtin={},concurrency=2,
    maxBytes=8*1024*1024,maxChunkBytes=512*1024,maxCacheBytes,retries=1,encodings=['identity']}={}){
    if(!size(concurrency)||concurrency>32||!size(maxBytes)||!size(maxChunkBytes)||
       !Number.isInteger(retries)||retries<0||retries>8)throw RangeError('invalid asset budget')
    if(!Array.isArray(encodings)||encodings[encodings.length-1]!=='identity'||
       encodings.some(e=>!['br','gzip','identity'].includes(e))||new Set(encodings).size!==encodings.length)
      throw RangeError('expected unique encodings ending in identity')
    if(typeof digest!=='function'||(read!=null&&typeof read!=='function')||
       (store!=null&&(typeof store.get!=='function'||typeof store.put!=='function')))
      throw TypeError('invalid asset adapter')
    this.assets=assetCatalog(manifest,version,maxChunkBytes)
    // Borrow existing packaged bytes. Recheck each slice before use just
    // like a cache hit, without copying the built-in model into storage.
    this.builtin=new Map()
    for(const [id,data] of Object.entries(builtin)){
      const asset=this.assets.get(id)
      if(!asset||!(data instanceof Uint8Array)||data.byteLength!==asset.bytes)
        throw RangeError('invalid built-in asset '+id)
      let at=0
      for(const part of asset.chunks){
        this.builtin.set(part.sha256,data.subarray(at,at+part.bytes))
        at+=part.bytes
      }
    }
    Object.defineProperty(this,'version',{value:version,enumerable:true})
    this.read=read
    this.digest=digest
    this.ownsStore=store===undefined
    this.store=this.ownsStore?memoryStore({maxBytes:maxCacheBytes}):store
    this.encodings=encodings.slice()
    this.retries=retries
    this.concurrency=concurrency
    this.maxBytes=maxBytes
    this.jobs=new Map()
    this.loads=new Set()
    this.disposed=false
    this.cachePeak=0
    this.queue=[]
    this.active=0
    this.reserved=0
    this.stats={requests:0,receivedBytes:0,builtin:0,hits:0,shared:0,invalid:0,writes:0,
      skipped:0,storageErrors:0,peakActive:0,peakBytes:0,lastError:null}
  }

  // Preserve the existing stats object. RAM cache and assembly are separate
  // budgets; neither includes returned arrays, native buffers or Wasm.
  resourceStats(){
    // An optional probe on a caller's store may be denied. Do not lose
    // the loader's own byte reservation when that happens.
    let cacheBytes,cachePeak
    try{
      const observe=this.store?.stats
      const cache=typeof observe==='function'?observe.call(this.store):null
      cacheBytes=cache?.bytes
      cachePeak=cache?.peak
    }catch{}
    return {bytes:this.reserved,peak:this.stats.peakBytes,limit:this.maxBytes,
      ownsStore:this.ownsStore,cacheKnown:!this.store||cacheBytes!=null,cacheBytes:cacheBytes??0,
      cachePeak:cachePeak??this.cachePeak,active:this.active,queued:this.queue.length,
      jobs:this.jobs.size,loads:this.loads.size,disposed:this.disposed,
      blocked:this.disposed||this.reserved>=this.maxBytes,lastError:this.stats.lastError}
  }
  // Links are identities, never extra charges. The default store is part of
  // this loader's teardown. The caller owns injected stores and transports.
  resourceLinks(){
    const links=[]
    if(this.store)links.push({resource:this.store,kind:'store',owned:this.ownsStore})
    if(this.read&&'resourceStats' in this.read)links.push({resource:this.read,kind:'io',owned:false})
    return links
  }
  async pressure(){
    for(const controller of [...this.loads])controller.abort()
    // Wait only for our cancelled jobs, never for a native task that
    // ignored its signal or for a new selection started by the host.
    const pending=[]
    for(const job of this.jobs.values())
      if(job.controller.signal.aborted)pending.push(job.promise.catch(()=>{}))
    // A caller-provided store may be shared by several loaders.
    if(this.ownsStore)pending.push(this.disposed?this.store?.dispose():this.store?.pressure())
    await Promise.all(pending)
  }
  dispose(){
    if(this.disposed)return this.disposal
    this.disposed=true
    if(this.ownsStore)this.cachePeak=this.store.stats().peak
    // pressure() dispatches abort synchronously. A listener can call
    // dispose() again before the first caller receives its promise.
    let finish
    this.disposal=new Promise(resolve=>{finish=resolve})
    finish(this.pressure())
    this.builtin.clear()
    this.assets.clear()
    this.read=this.store=this.digest=null
    return this.disposal
  }

  matches(data,part,signal=undefined){
    return new Promise((resolve,reject)=>{
      if(!(data instanceof Uint8Array)||data.byteLength!==part.bytes){resolve(false);return}
      const expected=part.sha256
      // A stalled platform digest needs neither the loader as its receiver
      // nor another promise between verification and the cancellation fence.
      const result=this.digest===sha256?sha256(data):this.digest(data)
      observeAsset(result,signal,hash=>resolve(hash===expected),reject)
    })
  }

  async resolve(part,offline,signal){
    check(signal)
    const {store,stats}=this,hash=part.sha256
    const local=this.builtin.get(hash)
    const storeSignal=this.ownsStore?undefined:signal
    if(local){
      const valid=await this.matches(local,part,signal)
      check(signal)
      if(valid){stats.builtin++;return local}
      this.builtin.delete(hash)
      stats.invalid++
    }
    if(store){
      let data
      try{data=await adapterResult(store.get(hash,part.bytes),storeSignal)}
      catch(error){
        check(signal)
        if(error?.code==='ASSET_DIGEST')stats.invalid++
        else stats.storageErrors++
      }
      check(signal)
      if(data!=null){
        const valid=await this.matches(data,part,signal)
        check(signal)
        if(valid){stats.hits++;return data}
        stats.invalid++
      }
    }
    check(signal)
    if(offline||!this.read)throw Error('offline cache miss '+hash)
    let error
    for(let round=0;round<=this.retries;round++)for(const encoding of this.encodings){
      check(signal)
      // A failed transport may attach its response buffer to the error.
      // Only the final attempt can surface it to this caller.
      error=null
      let data
      try{
        stats.requests++
        const request={...part,encoding,signal}
        const incoming=this.digest===sha256?this.read(request):this.read(request,this.digest)
        data=await adapterResult(incoming,signal)
        check(signal)
        if(data instanceof ArrayBuffer)data=new Uint8Array(data)
        if(data instanceof Uint8Array)stats.receivedBytes+=data.byteLength
      }catch(e){
        check(signal)
        if(e?.code==='ASSET_DIGEST')stats.invalid++
        error=e
        continue
      }
      const valid=await this.matches(data,part,signal)
      check(signal)
      if(!valid){
        stats.invalid++
        error=Error('chunk length or SHA-256 mismatch '+hash)
        continue
      }
      // A full, unavailable or failing cache does not invalidate verified RAM.
      if(store){
        try{
          const written=await adapterResult(store.put(hash,data),storeSignal)
          check(signal)
          if(written===false)stats.skipped++
          else{
            const copy=await adapterResult(store.get(hash,part.bytes),storeSignal)
            check(signal)
            const verified=await this.matches(copy,part,signal)
            // An old readback must never delete a replacement from a retry.
            check(signal)
            if(verified)stats.writes++
            else{
              stats.storageErrors++
              // A delayed readback is not proof that the current file is
              // bad. Persistent stores can revalidate before removal.
              const discard=store.removeInvalid??store.remove
              await adapterResult(discard?.call(store,hash),storeSignal)
            }
          }
        }catch{check(signal);stats.storageErrors++}
      }
      return data
    }
    check(signal)
    throw error
  }

  pump(){
    while(this.queue.length&&this.active<this.concurrency){
      const job=this.queue.shift()
      job.started=true
      this.active++
      this.stats.peakActive=Math.max(this.stats.peakActive,this.active)
      // The job promise already races the last subscriber's cancellation.
      // Observe both late outcomes even if the adapter ignores its signal.
      const task=this.resolve(job.part,job.offline,job.controller.signal)
      Promise.resolve(task).then(job.resolve,job.reject)
    }
  }

  chunk(part,offline,signal){
    check(signal)
    // An offline reader must never depend on an in-flight network request.
    const key=(offline?'local/':'')+part.sha256
    let job=this.jobs.get(key)
    if(job&&!job.controller.signal.aborted){
      this.stats.shared++
      return subscribe(job,signal)
    }
    job={key,part,offline,controller:new AbortController(),users:0,cancel:()=>{
      const index=this.queue.indexOf(job)
      if(index>=0){
        this.queue.splice(index,1)
        this.jobs.delete(key)
      }
      job.reject(aborted())
      job.controller.abort()
    }}
    job.promise=new Promise((resolve,reject)=>{job.resolve=resolve;job.reject=reject})
    // Release a permit exactly once, before waking subscribers. A cancelled
    // job may already have been replaced under the same key.
    const finish=()=>{
      job.settled=true
      if(this.jobs.get(key)===job)this.jobs.delete(key)
      if(job.started){this.active--;this.pump()}
    }
    job.promise.then(finish,finish)
    this.jobs.set(key,job)
    this.queue.push(job)
    const result=subscribe(job,signal)
    this.pump()
    return result
  }

  // Range requests fetch and verify only intersecting whole chunks. A full
  // request also authenticates the ordering against the asset's own digest.
  async load(id,{offset=0,length,version=this.version,offline=false,signal:external,onProgress}={}){
    check(external)
    if(this.disposed)throw Error('asset loader disposed')
    if(version!==this.version)throw Error('asset version mismatch')
    const asset=this.assets.get(id)
    if(!asset)throw RangeError('unknown asset '+id)
    if(length===undefined)length=asset.bytes-offset
    if(!Number.isSafeInteger(offset)||offset<0||!size(length)||length>asset.bytes-offset)
      throw RangeError('invalid asset range')
    if(length>this.maxBytes-this.reserved)throw RangeError('asset byte budget exceeded')
    const controller=new AbortController(),signal=controller.signal
    let out
    const cancel=()=>controller.abort()
    const release=()=>{
      out=null
      if(this.loads.delete(controller))this.reserved-=length
    }
    // Release synchronously on cancellation, before the next selection
    // tests a single-asset budget. The old assembly can no longer publish.
    this.loads.add(controller)
    this.reserved+=length
    this.stats.peakBytes=Math.max(this.stats.peakBytes,this.reserved)
    try{
      signal.addEventListener('abort',release)
      external?.addEventListener('abort',cancel)
      out=new Uint8Array(length)
      const unique=new Map()
      let start=0
      for(const part of asset.chunks){
        const end=start+part.bytes
        if(end>offset&&start<offset+length){
          if(!unique.has(part.sha256))unique.set(part.sha256,{part,starts:[]})
          unique.get(part.sha256).starts.push(start-offset)
        }
        if(end>=offset+length)break
        start=end
      }
      let copied=0,failure
      const pending=unique.values()
      const next=async()=>{
        for(const {part,starts} of pending){
          check(signal)
          try{
            const chunk=await this.chunk(part,offline,signal)
            check(signal)
            for(const at of starts){
              const view=chunk.subarray(Math.max(0,-at),Math.min(part.bytes,length-at))
              out.set(view,Math.max(0,at))
              copied+=view.byteLength
            }
            onProgress?.({id,loaded:copied,total:length})
          }catch(error){
            check(signal)
            // Finish independent chunks so retry needs only the missing ones.
            if(!failure)failure=error||Error('chunk failed')
          }
        }
      }
      await Promise.all(Array.from({length:Math.min(unique.size,this.concurrency)},next))
      check(signal)
      if(failure)throw failure
      if(copied!==length||(length===asset.bytes&&!await this.matches(out,asset,signal)))
        throw Error('asset length or SHA-256 mismatch')
      check(signal)
      return out
    }catch(error){
      check(signal)
      this.stats.lastError=String(error?.message??error)
      throw error
    }finally{
      release()
      signal.removeEventListener('abort',release)
      external?.removeEventListener('abort',cancel)
    }
  }
}

// Install the replacement before dispatching abort. A listener can select
// a newer actor, cancel, or dispose this slot synchronously.
function replaceSelection(slot,next){
  const request=slot.pending
  // A caller may observe the old rejection after its replacement finishes.
  slot.selection?.catch(()=>{})
  slot.loading=slot.selection=null
  slot.pending=next
  request?.abort()
}

// One slot per visible actor. Publish only after asynchronous preparation
// (e.g. Wasm instantiation) completes, retaining the last good frame on error.
export class AssetSlot {
  constructor(builtin){this.current=this.builtin=builtin;this.generation=0;this.disposed=false;this.lastError=null}
  // The selected actor belongs to its consumer. The loader accounts for
  // assembly and cache bytes; this slot only owns the pending selection.
  resourceStats(){
    return {bytes:0,peak:0,pending:!!this.pending,loading:!!this.loading,generation:this.generation,
      blocked:this.disposed,disposed:this.disposed,lastError:this.lastError}
  }
  cancel(){replaceSelection(this,null)}
  pressure(){this.cancel()}
  reset(){
    if(this.disposed)return
    this.current=this.builtin
    this.generation++
    this.cancel()
  }
  dispose(){
    if(this.disposed)return
    this.disposed=true
    this.cancel()
    this.current=this.builtin=null
  }
  select(loader,id,options={}){
    if(options.signal?.aborted)return Promise.reject(aborted())
    if(this.disposed)return Promise.reject(Error('asset slot disposed'))
    const request=new AbortController()
    replaceSelection(this,request)
    if(this.pending!==request||options.signal?.aborted){
      if(this.pending===request)this.cancel()
      const stale=Promise.reject(aborted())
      stale.catch(()=>{})
      return stale
    }
    const result=this.prepareAsset(request,loader,id,options)
    if(this.pending===request)this.selection=result
    else if(request.signal.aborted)result.catch(()=>{})
    return result
  }
  async prepareAsset(request,loader,id,{prepare=bytes=>bytes,signal,...options}){
    const stop=()=>{if(this.pending===request)this.cancel()}
    signal?.addEventListener('abort',stop)
    try{
      const task=loader.load(id,{...options,signal:request.signal})
      const loading=untilAssetAbort(task,request.signal)
      if(this.pending===request)this.loading=loading
      const bytes=await loading
      check(request.signal)
      this.loading=null
      const candidate=await untilAssetAbort(prepare(bytes,request.signal),request.signal)
      check(request.signal)
      this.current=candidate
      this.generation++
      return candidate
    }catch(error){
      check(request.signal)
      this.lastError=String(error?.message??error)
      throw error
    }finally{
      signal?.removeEventListener('abort',stop)
      if(this.pending===request)this.pending=this.loading=this.selection=null
    }
  }
}
