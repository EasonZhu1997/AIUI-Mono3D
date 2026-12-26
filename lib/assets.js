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
  return new Promise((resolve,reject)=>{
    let finished=false
    function finish(fn,value){
      if(finished)return
      finished=true
      signal?.removeEventListener('abort',stop)
      job.users--
      if(!job.users&&!job.settled)job.cancel()
      fn(value)
    }
    const stop=()=>finish(reject,aborted())
    signal?.addEventListener('abort',stop)
    job.promise.then(value=>finish(resolve,value),error=>finish(reject,error))
    if(signal?.aborted)stop()
  })
}

export class AssetLoader {
  constructor(manifest,{version,read,digest=sha256,store=memoryStore(),builtin={},concurrency=2,
    maxBytes=8*1024*1024,maxChunkBytes=512*1024,retries=1,encodings=['identity']}={}){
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
    this.store=store
    this.encodings=encodings.slice()
    this.retries=retries
    this.concurrency=concurrency
    this.maxBytes=maxBytes
    this.jobs=new Map()
    this.queue=[]
    this.active=0
    this.reserved=0
    this.stats={requests:0,receivedBytes:0,builtin:0,hits:0,shared:0,invalid:0,writes:0,
      skipped:0,storageErrors:0,peakActive:0,peakBytes:0}
  }

  async matches(data,part){
    return data instanceof Uint8Array&&data.byteLength===part.bytes&&await this.digest(data)===part.sha256
  }

  async resolve(part,offline,signal){
    check(signal)
    const {store,stats}=this,hash=part.sha256
    const local=this.builtin.get(hash)
    if(local){
      if(await this.matches(local,part)){stats.builtin++;return local}
      this.builtin.delete(hash)
      stats.invalid++
      check(signal)
    }
    if(store){
      let data
      try{data=await store.get(hash,part.bytes)}catch{stats.storageErrors++}
      check(signal)
      if(data!=null){
        if(await this.matches(data,part)){stats.hits++;return data}
        stats.invalid++
      }
    }
    check(signal)
    if(offline||!this.read)throw Error('offline cache miss '+hash)
    let error
    for(let round=0;round<=this.retries;round++)for(const encoding of this.encodings){
      check(signal)
      let data
      try{
        stats.requests++
        data=await this.read({...part,encoding,signal})
        if(data instanceof ArrayBuffer)data=new Uint8Array(data)
        if(data instanceof Uint8Array)stats.receivedBytes+=data.byteLength
      }catch(e){error=e;continue}
      check(signal)
      if(!await this.matches(data,part)){
        stats.invalid++
        error=Error('chunk length or SHA-256 mismatch '+hash)
        continue
      }
      check(signal)
      // A full, unavailable or failing cache does not invalidate verified RAM.
      if(store){
        try{
          if(await store.put(hash,data)===false)stats.skipped++
          else if(await this.matches(await store.get(hash,part.bytes),part))stats.writes++
          else{
            stats.storageErrors++
            await store.remove?.(hash)
          }
        }catch{stats.storageErrors++}
      }
      return data
    }
    check(signal)
    throw error
  }

  pump(){
    while(this.queue.length&&this.active<this.concurrency){
      const job=this.queue.shift()
      const finish=(fn,value)=>{
        job.settled=true
        if(this.jobs.get(job.key)===job)this.jobs.delete(job.key)
        this.active--
        fn(value)
        this.pump()
      }
      this.active++
      this.stats.peakActive=Math.max(this.stats.peakActive,this.active)
      this.resolve(job.part,job.offline,job.controller.signal)
        .then(bytes=>finish(job.resolve,bytes),error=>finish(job.reject,error))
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
        job.reject(aborted())
      }
      job.controller.abort()
    }}
    job.promise=new Promise((resolve,reject)=>{job.resolve=resolve;job.reject=reject})
    this.jobs.set(key,job)
    this.queue.push(job)
    const result=subscribe(job,signal)
    this.pump()
    return result
  }

  // Range requests fetch and verify only intersecting whole chunks. A full
  // request also authenticates the ordering against the asset's own digest.
  async load(id,{offset=0,length,version=this.version,offline=false,signal,onProgress}={}){
    check(signal)
    if(version!==this.version)throw Error('asset version mismatch')
    const asset=this.assets.get(id)
    if(!asset)throw RangeError('unknown asset '+id)
    if(length===undefined)length=asset.bytes-offset
    if(!Number.isSafeInteger(offset)||offset<0||!size(length)||length>asset.bytes-offset)
      throw RangeError('invalid asset range')
    if(length>this.maxBytes-this.reserved)throw RangeError('asset byte budget exceeded')
    this.reserved+=length
    this.stats.peakBytes=Math.max(this.stats.peakBytes,this.reserved)
    try{
      const out=new Uint8Array(length),unique=new Map()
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
      if(copied!==length||(length===asset.bytes&&!await this.matches(out,asset)))
        throw Error('asset length or SHA-256 mismatch')
      check(signal)
      return out
    }finally{this.reserved-=length}
  }
}

// One slot per visible actor. Publish only after asynchronous preparation
// (e.g. Wasm instantiation) completes, retaining the last good frame on error.
export class AssetSlot {
  constructor(builtin){this.current=this.builtin=builtin;this.generation=0}
  cancel(){
    this.pending?.abort()
    this.pending=null
  }
  reset(){this.cancel();this.current=this.builtin;this.generation++}
  async select(loader,id,{prepare=bytes=>bytes,signal,...options}={}){
    check(signal)
    this.cancel()
    const request=this.pending=new AbortController()
    const stop=()=>request.abort()
    signal?.addEventListener('abort',stop)
    let task
    try{
      // Let a cancelled load release its assembly budget before reserving
      // the next one. Never wait for a stale asynchronous model decoder.
      const load=()=>loader.load(id,{...options,signal:request.signal})
      task=this.loading=this.loading?this.loading.then(load,load):load()
      const bytes=await task
      check(request.signal)
      this.loading=null
      const candidate=await prepare(bytes,request.signal)
      check(request.signal)
      this.current=candidate
      this.generation++
      return candidate
    }catch(error){
      check(request.signal)
      throw error
    }finally{
      signal?.removeEventListener('abort',stop)
      if(this.loading===task)this.loading=null
      if(this.pending===request)this.pending=null
    }
  }
}
