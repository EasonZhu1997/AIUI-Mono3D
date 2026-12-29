// Optional Web and Ink adapters. Importing this module opens no files or sockets.
export async function sha256(bytes){
  const subtle=globalThis.crypto?.subtle
  if(typeof subtle?.digest!=='function')throw Error('SHA-256 unavailable')
  const pending=subtle.digest('SHA-256',bytes)
  // A platform digest may remain pending after its caller cancelled.
  bytes=null
  const hash=await pending
  const digits='0123456789abcdef'
  let text=''
  for(const byte of new Uint8Array(hash))text+=digits[byte>>>4]+digits[byte&15]
  return text
}

const hex=/^[a-f0-9]{64}$/
function key(hash){
  if(typeof hash!=='string'||!hex.test(hash))throw RangeError('invalid content key')
  return hash
}
function chunkLimit(n,max){
  if(!Number.isSafeInteger(n)||n<1||!Number.isSafeInteger(max)||max<1||n>max)
    throw RangeError('invalid chunk size')
}
function binary(buffer){
  if(!(buffer instanceof ArrayBuffer))throw TypeError('expected binary chunk')
  return new Uint8Array(buffer)
}
function digestMismatch(hash){
  const error=Error('chunk SHA-256 mismatch '+hash)
  error.code='ASSET_DIGEST'
  return error
}
function ioAbort(){
  const error=Error('request aborted')
  error.name='AbortError'
  return error
}

// Reads and the cold usage scan have interruptible steps. Never race a mutation
// against cancellation. The native task may retain its reactions forever,
// so leave them with no references to the scanner, its waiter or its data.
function scanStep(task,scan){
  if(!scan)return task
  return new Promise((resolve,reject)=>{
    function finish(fn,value){
      if(!scan)return
      scan.stop=null
      scan=resolve=reject=null
      fn(value)
    }
    scan.stop=()=>finish(reject,ioAbort())
    Promise.resolve(task).then(value=>finish(resolve,value),error=>finish(reject,error))
    if(scan?.cancelled)scan.stop()
  })
}
function checkScan(scan){
  if(scan?.cancelled)throw ioAbort()
}

// Drive a read with one detachable continuation, rather than a separate
// abort race for every handle, snapshot, buffer and digest. A late native
// promise can retain the callbacks, never the old iterator or its bytes.
function runSnapshot(request,steps,finish){
  request.stop=()=>{request=steps=finish=null}
  function fail(error){
    if(!finish)return
    let missing=false
    try{missing=error?.name==='NotFoundError'}catch{}
    finish?.(missing,missing?null:error)
  }
  function advance(value){
    if(!steps)return
    try{
      const step=steps.next(value)
      // A synchronous host hook may already have cancelled this request.
      // Still observe a returned promise so its rejection is handled.
      if(step.done)finish?.(true,step.value)
      else Promise.resolve(step.value).then(advance,fail)
    }catch(error){fail(error)}
  }
  advance()
}

// One writer per namespace. Keep existing offline assets on a full volume.
// Enumerate the namespace once on first write, including after a cold restart.
function bounded(files,maxBytes){
  if(!Number.isSafeInteger(maxBytes)||maxBytes<0)throw RangeError('invalid cache budget')
  let sizes,used=0,peak=0,tail=Promise.resolve(),disposal,lastError=null,queued=0
  let known=false,readEpoch=0
  function queue(fn,epoch){
    if(disposal)return Promise.reject(Error('asset store disposed'))
    queued++
    const result=tail.then(fn)
    tail=result.then(()=>{queued--},error=>{
      queued--
      sizes=null
      known=false
      try{
        if(epoch!==undefined&&epoch!==readEpoch&&error?.name==='AbortError')return
        lastError=String(error?.message??error)
      }catch{lastError='storage error'}
    })
    return result
  }
  async function index(epoch){
    // An older queued usage() must not start another scan after pressure.
    // A put() must still index the namespace in its original queue slot.
    if(epoch!==undefined&&epoch!==readEpoch)throw ioAbort()
    const next=await files.list(epoch!==undefined)
    if(epoch!==undefined&&epoch!==readEpoch)throw ioAbort()
    sizes=next
    used=0
    for(const n of sizes.values())used+=n
    peak=Math.max(peak,used)
    known=true
  }
  const stats=()=>({bytes:files.clear?used:0,peak:files.clear?peak:0})
  function release(){
    files.clear?.()
    sizes=null
    if(files.clear)used=0
  }
  function remove(hash,onlyInvalid){
    key(hash)
    return queue(async()=>{
      const removing=files.remove(hash,onlyInvalid)
      if(removing&&await removing===false)return
      if(sizes){used-=sizes.get(hash)||0;sizes.delete(hash)}
      else known=false
    })
  }
  return {
    maxBytes,
    stats,
    resourceStats:()=>({queued,blocked:!!disposal,disposed:!!disposal,lastError,
      ...(files.clear?{...stats(),limit:maxBytes}:{...files.readStats(),persistentBytes:known?used:null,
        persistentLimit:maxBytes,indexed:!!sizes})}),
    // Wait for earlier writes and close their handles before dropping the
    // directory reference. Persistent files belong to the next session.
    dispose(){
      if(!disposal){
        disposal=queue(()=>{release();files.dispose?.()})
        readEpoch++
        files.cancelReads?.()
      }
      return disposal
    },
    // A pressure warning can drop RAM, never persistent offline assets.
    pressure(){
      if(disposal)return disposal
      readEpoch++
      files.cancelReads?.()
      if(queued||!files.clear)return queue(release)
      // Hiding a page may suspend its event loop immediately. Drop idle
      // RAM now, but never move a clear ahead of an outstanding mutation.
      release()
      return tail
    },
    usage(){
      const epoch=files.cancelReads?readEpoch:undefined
      return queue(async()=>{if(!sizes)await index(epoch);return used},epoch)
    },
    get(hash,n){
      if(disposal)throw Error('asset store disposed')
      return files.get(key(hash),n)
    },
    put(hash,data){
      key(hash)
      if(!(data instanceof Uint8Array)||!data.byteLength)throw TypeError('expected nonempty chunk')
      return queue(async()=>{
        // Even replacing the only existing entry cannot make this fit.
        // Do not block a verified first use on an unnecessary cold scan.
        if(data.byteLength>maxBytes)return false
        if(!sizes)await index()
        const next=used-(sizes.get(hash)||0)+data.byteLength
        if(next>maxBytes)return false
        // RAM mutations finish inline. Persistent adapters return a promise
        // that must commit before publishing the new size or unblocking I/O.
        const writing=files.put(hash,data)
        if(writing)await writing
        sizes.set(hash,data.byteLength)
        used=next
        peak=Math.max(peak,used)
        return true
      })
    },
    remove:hash=>remove(hash,false),
    removeInvalid:hash=>remove(hash,true)
  }
}

export function memoryStore({maxBytes=4*1024*1024}={}){
  const data=new Map()
  return bounded({
    clear:()=>data.clear(),
    list:()=>new Map(Array.from(data,([k,v])=>[k,v.byteLength])),
    get(hash,n){
      const bytes=data.get(hash)
      return bytes&&bytes.byteLength===n?new Uint8Array(bytes):null
    },
    put:(hash,bytes)=>{data.set(hash,new Uint8Array(bytes))},
    remove:hash=>{data.delete(hash)}
  },maxBytes)
}

// Only the actual OPFS implementation can attest to a checked snapshot or
// commit. A duck-typed adapter, changed method or different digest must still
// go through the loader's independent checks. Never expose the registry.
const verifiedStores=typeof WeakMap==='function'?new WeakMap():null
export function verifiedAssetStore(store,digest){
  const entry=verifiedStores?.get(store)
  if(entry&&entry.digest===digest&&entry.get===store.get&&entry.put===store.put)return entry.access
}

export function opfsStore(storage,{maxBytes=16*1024*1024,directory='mono3d-assets',
  digest=sha256,maxChunkBytes=512*1024,managedKeys}={}){
  if(typeof directory!=='string'||!/^[a-z0-9_-]{1,64}$/i.test(directory))throw RangeError('cache directory')
  chunkLimit(1,maxChunkBytes)
  if(typeof digest!=='function')throw TypeError('invalid digest')
  // Existing users dedicate the directory's SHA-256 names to this cache.
  // A manifest-scoped consumer can narrow that set, including for repairs.
  const allowed=managedKeys==null?null:new Set(Array.from(managedKeys,key))
  const managed=name=>typeof name==='string'&&hex.test(name)&&(!allowed||allowed.has(name))
  const reads=new Set(),shared=new Map()
  let pending,openingRead,closed=false,reading=0,readPeak=0
  function reserve(n){
    reading+=n
    readPeak=Math.max(readPeak,reading)
  }
  function root(scan){
    if(pending)return scanStep(pending,scan)
    const opening=(async()=>{
      const top=await scanStep(storage.getDirectory(),scan)
      if(closed)throw Error('asset store disposed')
      if(pending!==opening)throw ioAbort()
      checkScan(scan)
      return scanStep(top.getDirectoryHandle(directory,{create:true}),scan)
    })()
    pending=opening
    opening.catch(()=>{if(pending===opening)pending=null})
    return opening
  }
  // Concurrent cold reads share one cancellable opening. A writer must not
  // join that ticket: it must finish even if pressure retires all readers.
  // Publish before calling a host that can synchronously hide or reopen.
  function readRoot(request){
    if(pending)return pending
    let opening=openingRead,start
    if(!opening){
      opening=openingRead={users:0,task:new Promise(resolve=>{start=resolve})}
      opening.task.then(()=>{
        if(openingRead!==opening)return
        openingRead=null
        pending??=opening.task
      },()=>{if(openingRead===opening)openingRead=null})
    }
    // No single file read owns the namespace. Its initiating subscriber may
    // leave while a different key is still waiting for the same open.
    request.opening=opening
    opening.users++
    if(start)start((async()=>{
      const top=await scanStep(storage.getDirectory(),opening)
      checkScan(opening)
      return scanStep(top.getDirectoryHandle(directory,{create:true}),opening)
    })())
    return opening.task
  }
  function leaveRoot(request){
    const opening=request.opening
    if(opening&&--opening.users===0&&openingRead===opening){
      openingRead=null
      opening.cancelled=true
      opening.stop?.()
    }
  }
  async function snapshot(dir,name,scan){
    const file=await scanStep(dir.getFileHandle(name,{create:false}),scan)
    checkScan(scan)
    return scanStep(file.getFile(),scan)
  }
  // Missing crypto, unreadable snapshots and inconsistent metadata are not
  // evidence of damage. Never delete a file on any of those failures.
  function snapshotBytes(buffer,size){
    const data=binary(buffer)
    if(data.length!==size)throw Error('OPFS read failed')
    return data
  }
  async function contents(file,hash,scan){
    checkScan(scan)
    if(file.size===0)return null
    chunkLimit(file.size,maxChunkBytes)
    const size=file.size
    reserve(size)
    try{
      const data=snapshotBytes(await scanStep(file.arrayBuffer(),scan),size)
      checkScan(scan)
      return key(await scanStep(digest(data),scan))===hash?data:null
    }finally{reading-=size}
  }
  async function remove(dir,name,onlyInvalid,scan){
    if(!managed(name))throw Error('unmanaged OPFS key')
    try{
      // A fresh file may have replaced a torn snapshot during enumeration.
      if(onlyInvalid){
        const file=await snapshot(dir,name,scan)
        if(file.size>maxChunkBytes||await contents(file,name,scan))return false
      }else{
        // removeEntry({recursive:false}) also accepts empty directories.
        // Confirm the entry is still a file before explicit removal.
        await dir.getFileHandle(name,{create:false})
      }
      checkScan(scan)
      shared.delete(name)
      try{await dir.removeEntry(name,{recursive:false})}
      finally{shared.delete(name)}
    }
    catch(error){if(error.name!=='NotFoundError')throw error}
  }
  function* read(hash,n,request){
    const dir=yield readRoot(request)
    const handle=yield dir.getFileHandle(hash,{create:false})
    const file=yield handle.getFile()
    if(file.size!==n)return null
    checkScan(request)
    let data=snapshotBytes(yield file.arrayBuffer(),n)
    // Isolate a shared verification from a host retaining its ArrayBuffer.
    if(request.shared)data=data.slice()
    if(key(yield digest(data))!==hash)throw digestMismatch(hash)
    return data
  }
  // Coalesce only live snapshots of the same key *and* length. Direct
  // store.get() calls keep their own snapshots. No successful result is
  // memoized across reads, even when a later file has the same metadata.
  // Keep this scope independent of the first subscriber. A remaining
  // reader may be parked on a host operation long after that caller left.
  function startRead(hash,n,share){
    const request={shared:share,waiters:new Set(),cancel(){
      request.cancelled=true
      request.stop?.()
      finish(false,ioAbort())
    }}
    reads.add(request)
    reserve(n)
    if(share){
      if(!shared.has(hash))shared.set(hash,new Map())
      shared.get(hash).set(n,request)
    }
    request.start=()=>runSnapshot(request,read(hash,n,request),finish)
    function finish(ok,value){
      if(!reads.delete(request))return
      request.stop=null
      const group=shared.get(hash)
      if(group?.get(n)===request){
        group.delete(n)
        if(!group.size)shared.delete(hash)
      }
      leaveRoot(request)
      reading-=n
      for(const waiter of request.waiters){
        request.waiters.delete(waiter)
        try{waiter.signal?.removeEventListener('abort',waiter.stop)}catch{}
        if(!ok)waiter.reject(value)
        else if(value&&request.waiters.size){
          try{waiter.resolve(value.slice())}catch(error){waiter.reject(error)}
        }else waiter.resolve(value)
      }
    }
    return request
  }
  function get(hash,n,signal){
    return new Promise((resolve,reject)=>{
      chunkLimit(n,maxChunkBytes)
      if(!managed(hash))throw Error('unmanaged OPFS key')
      if(signal?.aborted)throw ioAbort()
      let request=signal&&shared.get(hash)?.get(n)
      const fresh=!request
      if(fresh)request=startRead(hash,n,!!signal)
      function leave(error){
        if(!request.waiters.delete(waiter))return
        try{signal.removeEventListener('abort',waiter.stop)}catch{}
        reject(error)
        if(!request.waiters.size)request.cancel()
      }
      const waiter={resolve,reject,signal,stop:()=>leave(ioAbort())}
      request.waiters.add(waiter)
      try{
        signal?.addEventListener('abort',waiter.stop)
        if(signal?.aborted)waiter.stop()
      }catch(error){leave(error)}
      if(fresh&&!request.cancelled)request.start()
    })
  }
  async function list(scan){
    const dir=await root(scan),sizes=new Map(),damaged=[]
    if(scan)scan.opening=false
    checkScan(scan)
    // Ink exposes a synchronous iterator, browsers an asynchronous one.
    // Close either iterator even if next() itself never settles.
    const source=dir.keys(),iterator=source[Symbol.asyncIterator]?.()??source[Symbol.iterator]()
    let done=false
    try{
      for(;;){
        checkScan(scan)
        const step=await scanStep(iterator.next(),scan)
        checkScan(scan)
        if(step.done){done=true;break}
        const name=step.value
        if(!managed(name))continue
        let file
        try{file=await snapshot(dir,name,scan)}catch(error){
          if(error.name==='NotFoundError'||error.name==='TypeMismatchError')continue
          throw error
        }
        // Keep larger legacy objects charged without buffering or removing
        // them. Only a verified mismatch in our own key space is disposable.
        if(!Number.isSafeInteger(file.size)||file.size<0)throw Error('invalid OPFS size')
        if(file.size>maxChunkBytes||await contents(file,name,scan))sizes.set(name,file.size)
        else damaged.push(name)
      }
    }finally{
      if(!done)try{await scanStep(iterator.return?.(),scan)}catch{}
    }
    for(const name of damaged){
      checkScan(scan)
      const removed=await remove(dir,name,true,scan)
      checkScan(scan)
      if(removed===false)sizes.set(name,(await snapshot(dir,name,scan)).size)
    }
    return sizes
  }
  const store=bounded({
    dispose(){closed=true;pending=storage=digest=null;allowed?.clear();verifiedStores?.delete(store)},
    readStats:()=>({bytes:reading,peak:readPeak,active:reads.size}),
    cancelReads(){for(const request of [...reads])request.cancel()},
    async list(interruptible){
      if(!interruptible)return list()
      const scan={opening:true,cancel(){
        if(scan.cancelled)return
        scan.cancelled=true
        if(scan.opening)pending=null
        scan.stop?.()
      }}
      reads.add(scan)
      try{return await list(scan)}finally{
        reads.delete(scan)
      }
    },
    get,
    async put(hash,data){
      chunkLimit(data.byteLength,maxChunkBytes)
      if(!managed(hash))throw Error('unmanaged OPFS key')
      if(await digest(data)!==hash)throw Error('OPFS SHA-256 mismatch')
      const dir=await root()
      // Objects are immutable. Even an in-place Ink writer can never
      // truncate a good old copy. Do not assume support for move() or swap.
      let previous
      try{previous=await snapshot(dir,hash)}
      catch(error){if(error.name!=='NotFoundError')throw error}
      if(previous&&await contents(previous,hash)){
        if(previous.size!==data.byteLength)throw Error('OPFS size mismatch')
        return
      }
      let writer
      try{
        shared.delete(hash)
        const file=await dir.getFileHandle(hash,{create:true})
        writer=await file.createWritable()
        await writer.write(data)
        await writer.close()
        writer=null
        const copy=await snapshot(dir,hash)
        if(copy.size!==data.length||!await contents(copy,hash))throw Error('OPFS write mismatch')
      }catch(error){
        try{await writer?.abort?.()}catch{}
        // An open writer still owns an uncommitted target, even if a failed
        // close exposed all its bytes in place. Once close succeeds only a
        // verified mismatch permits removal. Preserve unreadable snapshots.
        try{await remove(dir,hash,!writer)}catch{}
        throw error
      }finally{shared.delete(hash)}
    },
    async remove(hash,onlyInvalid){
      return remove(await root(),hash,onlyInvalid)
    }
  },maxBytes)
  const status=store.resourceStats
  const access=Object.freeze({
    get(hash,n,signal){
      if(status().disposed)throw Error('asset store disposed')
      return get(key(hash),n,signal)
    },
    put:store.put
  })
  verifiedStores?.set(store,{get:store.get,put:store.put,digest,access})
  // Opening a namespace is much cheaper than enumerating and hashing it.
  // Do not expose the directory or weaken the normal per-file checks.
  store.ready=async()=>{
    if(store.resourceStats().disposed)throw Error('asset store disposed')
    const dir=await root()
    if(store.resourceStats().disposed)throw Error('asset store disposed')
    if(typeof dir?.getFileHandle!=='function'||typeof dir.keys!=='function')
      throw Error('incomplete OPFS directory')
  }
  return store
}

// An explicit opt-in for hosts where storage is advertised but unavailable
// (e.g. a private browsing session). Configuration errors never fall back.
export async function openAssetStore(storage,{memoryBytes,onMode,...options}={}){
  if(memoryBytes!==undefined&&(!Number.isSafeInteger(memoryBytes)||memoryBytes<0))
    throw RangeError('invalid RAM cache budget')
  if(onMode!=null&&typeof onMode!=='function')throw TypeError('invalid store callback')
  const store=opfsStore(storage,options)
  try{await store.ready()}
  catch(error){
    await store.dispose()
    const ram=memoryStore({maxBytes:memoryBytes??Math.min(store.maxBytes,4*1024*1024)})
    onMode?.('memory',storage&&error?.name||'opfs-unavailable')
    return ram
  }
  onMode?.('opfs',null)
  return store
}

// Optional HTTP transports
function assetHttpError(status){
  const error=Error('HTTP '+status)
  error.code='ASSET_HTTP'
  if(Number.isInteger(status))error.status=status
  return error
}
function url(base,sha256,encoding){
  const suffix=encoding==='br'?'.br':encoding==='gzip'?'.gz':''
  return base.replace(/\/$/,'')+'/'+key(sha256)+'.bin'+suffix
}

// Deadlines must also settle when a custom fetch ignores AbortSignal, the
// body reader hangs, or a native task fails to call either callback.
function checkedReader(base,{timeout=15000,maxChunkBytes=512*1024,digest},open){
  const active=new Set()
  let reserved=0,peak=0,disposed=false,lastError=null
  function abortTransport(cancel){
    try{
      const task=cancel?.()
      if(task?.then)Promise.resolve(task).catch(()=>{})
    }catch{}
  }
  async function read(part,loaderDigest=sha256){
    if(disposed)throw Error('asset reader disposed')
    const {bytes,sha256:hash,encoding}=part
    let signal=part.signal,verify=digest??loaderDigest
    chunkLimit(bytes,maxChunkBytes)
    if(typeof verify!=='function')throw TypeError('invalid digest')
    if(!Number.isSafeInteger(timeout)||timeout<1||timeout>2147483647)throw RangeError('invalid timeout')
    const path=url(base,hash,encoding)
    let stop,ended=false,timer,cancel,chunk
    const result=new Promise((resolve,reject)=>{
      function finish(fn,value){
        if(ended)return
        ended=true
        if(active.delete(stop))reserved-=bytes
        if(fn===reject)try{
          if(value?.name!=='AbortError')lastError=String(value?.message??value)
        }catch{lastError='request failed'}
        resolve=reject=chunk=null
        fn(value)
      }
      stop=cancelled=>{
        if(ended)return
        cancelled=cancelled||signal?.aborted
        const error=cancelled?ioAbort():Error('request timed out (timeout '+timeout+' ms)')
        if(!cancelled)error.name='TimeoutError'
        finish(reject,error)
        abortTransport(cancel)
      }
      if(signal?.aborted||disposed){stop(true);return}
      active.add(stop)
      reserved+=bytes
      peak=Math.max(peak,reserved)
      signal?.addEventListener('abort',stop)
      if(ended||signal?.aborted){stop(true);return}
      timer=setTimeout(()=>stop?.(false),timeout)
      const attach=fn=>{if(ended)abortTransport(fn);else cancel=fn}
      open(path,{bytes,encoding,timeout,attach,current:()=>!ended}).then(data=>{
        if(ended)return
        if(data.byteLength!==bytes)throw Error(data.byteLength>bytes?'oversized chunk':'short chunk')
        chunk=data
        return verify(data)
      }).then(actual=>{
        if(ended)return
        if(actual!==hash)finish(reject,digestMismatch(hash))
        else finish(resolve,chunk)
      },error=>finish(reject,error))
    })
    try{return await result}
    finally{
      ended=true
      if(active.delete(stop))reserved-=bytes
      if(timer!==undefined)clearTimeout(timer)
      signal?.removeEventListener('abort',stop)
      // An ignored read or digest may still own a promise reaction.
      stop=timer=cancel=signal=verify=null
    }
  }
  // Reserve the expected decoded bytes while a transfer or digest is in
  // flight. A native fetch/wx buffer is opaque and may exceed that size.
  read.stats=read.resourceStats=()=>({bytes:reserved,peak,active:active.size,
    maxChunkBytes,disposed,blocked:disposed,lastError})
  read.pressure=()=>{for(const stop of [...active])stop(true)}
  read.dispose=()=>{
    if(disposed)return
    disposed=true
    read.pressure()
    open=digest=null
  }
  return read
}

// Limit DECODED bytes. Content-Length usually describes the compressed body.
// Never set Accept-Encoding or decompress a second time.
export function webReader(base,{fetch:request=globalThis.fetch,requireStream=false,onMode,...options}={}){
  if(typeof requireStream!=='boolean'||(onMode!=null&&typeof onMode!=='function'))
    throw TypeError('invalid web reader options')
  return checkedReader(base,options,async(path,{bytes,encoding,attach})=>{
    if(typeof request!=='function')throw Error('fetch unavailable')
    let controller=new AbortController(),reader,body,out,response
    function checkRequest(){
      if(!controller||controller.signal.aborted)throw Error('request aborted')
    }
    function release(cancel){
      const active=reader,unused=body
      reader=body=response=null
      // A cancelled native read may never settle. Drop our decoded buffer
      // before invoking host cleanup, which can call back synchronously.
      if(cancel)out=null
      // A non-cooperative fetch may deliver a response after cancellation.
      // Cancel an untouched body, never a stream locked by another reader.
      if(cancel)try{
        const source=active||(!unused?.locked&&unused)
        if(typeof source?.cancel==='function')Promise.resolve(source.cancel()).catch(()=>{})
      }catch{}
      if(active)try{active.releaseLock()}catch{}
    }
    attach(()=>{
      const active=controller
      controller=null
      try{active?.abort()}finally{release(true)}
    })
    try{
      response=await request(path,{signal:controller.signal})
      body=response?.body
      checkRequest()
      if(response?.status!==200)throw assetHttpError(response?.status)
      if(response.bodyUsed||body?.locked){
        body=null
        throw TypeError('response already consumed or locked')
      }
      const getReader=body?.getReader
      if(typeof getReader!=='function'){
        if(requireStream)throw Error('stream unavailable')
        // A cross-origin response may hide Content-Encoding from script.
        const headers=response.headers
        if(response.type!=='cors'&&(!encoding||encoding==='identity')&&typeof headers?.get==='function'){
          const coding=headers.get('Content-Encoding')
          if((!coding||coding==='identity')&&Number(headers.get('Content-Length'))>bytes)
            throw Error('oversized chunk')
        }
        const readBuffer=response.arrayBuffer
        if(typeof readBuffer!=='function')throw TypeError('expected binary response')
        onMode?.('buffered','no-reader')
        checkRequest()
        return binary(await readBuffer.call(response))
      }
      reader=getReader.call(body)
      onMode?.('stream',null)
      checkRequest()
      out=new Uint8Array(bytes)
      let at=0
      for(;;){
        const chunk=await reader.read()
        checkRequest()
        if(chunk?.done===true&&chunk.value===undefined)break
        const value=chunk?.value
        if(chunk?.done!==false||!(value instanceof Uint8Array))throw TypeError('expected binary stream')
        if(!value.byteLength)throw Error('short chunk')
        if(value.byteLength>bytes-at)throw Error('oversized chunk')
        out.set(value,at)
        at+=value.byteLength
      }
      if(at!==bytes)throw Error('short chunk')
      release(false)
      return out
    }catch(error){
      release(true)
      controller?.abort()
      throw error
    }
  })
}

// A native task may keep both callbacks forever. Disconnect its handlers
// before invoking abort, which can synchronously deliver a late result.
function inkReply(resolve,reject){
  function settle(fn,value){
    if(!fn)return
    resolve=reject=null
    fn(value)
  }
  return {
    success:value=>settle(resolve,value),
    fail:()=>settle(reject,Object.assign(Error('request failed'),{code:'ASSET_NETWORK'})),
    cancel:error=>settle(reject,error)
  }
}

// Inject the default import from 'wx'. Like fetch without a stream this
// buffers a complete reply. Use small objects from controlled origins.
export function inkReader(base,wx,options={}){
  return checkedReader(base,options,async(path,{timeout,attach,current})=>{
    const response=await new Promise((resolve,reject)=>{
      const {success,fail,cancel}=inkReply(resolve,reject)
      let task
      try{
        task=wx.request({url:path,method:'GET',responseType:'arraybuffer',timeout,success,fail})
      }catch(error){cancel(error);return}
      attach(()=>{
        cancel(ioAbort())
        return task?.abort?.()
      })
    })
    if(!current())throw ioAbort()
    if(response?.statusCode!==200)throw assetHttpError(response?.statusCode)
    return binary(response.data)
  })
}
