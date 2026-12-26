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

// One writer per namespace. Keep existing offline assets on a full volume.
// Enumerate the namespace once on first write, including after a cold restart.
function bounded(files,maxBytes){
  if(!Number.isSafeInteger(maxBytes)||maxBytes<0)throw RangeError('invalid cache budget')
  let sizes,used=0,peak=0,tail=Promise.resolve(),disposal,lastError=null,queued=0
  function queue(fn){
    if(disposal)return Promise.reject(Error('asset store disposed'))
    queued++
    const result=tail.then(fn)
    tail=result.then(()=>{queued--},error=>{
      queued--
      sizes=null
      try{lastError=String(error?.message??error)}catch{lastError='storage error'}
    })
    return result
  }
  async function index(){
    sizes=await files.list()
    used=0
    for(const n of sizes.values())used+=n
    peak=Math.max(peak,used)
  }
  const stats=()=>({bytes:files.clear?used:0,peak:files.clear?peak:0})
  function release(){
    files.clear?.()
    sizes=null
    used=0
  }
  return {
    maxBytes,
    stats,
    resourceStats:()=>({...stats(),blocked:!!disposal,disposed:!!disposal,lastError}),
    // Wait for earlier writes and close their handles before dropping the
    // directory reference. Persistent files belong to the next session.
    dispose(){
      if(!disposal)disposal=queue(()=>{release();files.dispose?.()})
      return disposal
    },
    // A pressure warning can drop RAM, never persistent offline assets.
    pressure(){
      if(disposal)return disposal
      if(queued||!files.clear)return queue(release)
      // Hiding a page may suspend its event loop immediately. Drop idle
      // RAM now, but never move a clear ahead of an outstanding mutation.
      release()
      return tail
    },
    usage:()=>queue(async()=>{if(!sizes)await index();return used}),
    get(hash,n){
      if(disposal)throw Error('asset store disposed')
      return files.get(key(hash),n)
    },
    put(hash,data){
      key(hash)
      if(!(data instanceof Uint8Array)||!data.byteLength)throw TypeError('expected nonempty chunk')
      return queue(async()=>{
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
    remove(hash){
      key(hash)
      return queue(async()=>{
        const removing=files.remove(hash)
        if(removing)await removing
        if(sizes){used-=sizes.get(hash)||0;sizes.delete(hash)}
      })
    }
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

export function opfsStore(storage,{maxBytes=16*1024*1024,directory='mono3d-assets',
  digest=sha256,maxChunkBytes=512*1024}={}){
  if(typeof directory!=='string'||!/^[a-z0-9_-]{1,64}$/i.test(directory))throw RangeError('cache directory')
  chunkLimit(1,maxChunkBytes)
  if(typeof digest!=='function')throw TypeError('invalid digest')
  let pending
  function root(){
    if(!pending)pending=(async()=>{
      const top=await storage.getDirectory()
      return top.getDirectoryHandle(directory,{create:true})
    })().catch(error=>{pending=null;throw error})
    return pending
  }
  async function snapshot(dir,name){
    const file=await dir.getFileHandle(name,{create:false})
    return file.getFile()
  }
  // Missing crypto, unreadable snapshots and inconsistent metadata are not
  // evidence of damage. Never delete a file on any of those failures.
  async function contents(file,hash){
    if(file.size===0)return null
    chunkLimit(file.size,maxChunkBytes)
    const data=binary(await file.arrayBuffer())
    if(data.length!==file.size)throw Error('OPFS read failed')
    return key(await digest(data))===hash?data:null
  }
  async function remove(dir,name){
    try{await dir.removeEntry(name,{recursive:false})}
    catch(error){if(error.name!=='NotFoundError')throw error}
  }
  const store=bounded({
    dispose(){pending=storage=null},
    async list(){
      const dir=await root(),sizes=new Map(),damaged=[]
      // Ink exposes a synchronous iterator, browsers an asynchronous one.
      for await(const name of dir.keys()){
        if(!hex.test(name))continue
        const file=await snapshot(dir,name)
        // Keep larger legacy objects charged without buffering or removing
        // them. Only a verified mismatch in our own key space is disposable.
        if(!Number.isSafeInteger(file.size)||file.size<0)throw Error('invalid OPFS size')
        if(file.size>maxChunkBytes||await contents(file,name))sizes.set(name,file.size)
        else damaged.push(name)
      }
      for(const name of damaged)await remove(dir,name)
      return sizes
    },
    async get(hash,n){
      chunkLimit(n,maxChunkBytes)
      try{
        const file=await snapshot(await root(),hash)
        if(file.size!==n)return null
        const data=await contents(file,hash)
        if(!data)throw digestMismatch(hash)
        return data
      }catch(error){
        if(error.name==='NotFoundError')return null
        throw error
      }
    },
    async put(hash,data){
      chunkLimit(data.byteLength,maxChunkBytes)
      if(await digest(data)!==hash)throw Error('OPFS SHA-256 mismatch')
      const dir=await root()
      // Objects are immutable. Even an in-place Ink writer can never
      // truncate a good old copy. Do not assume support for move() or swap.
      let previous
      try{previous=await snapshot(dir,hash)}
      catch(error){if(error.name!=='NotFoundError')throw error}
      if(previous&&await contents(previous,hash))return
      let writer
      try{
        const file=await dir.getFileHandle(hash,{create:true})
        writer=await file.createWritable()
        await writer.write(data)
        await writer.close()
        writer=null
        const copy=await snapshot(dir,hash)
        if(copy.size!==data.length||!await contents(copy,hash))throw Error('OPFS write mismatch')
      }catch(error){
        try{await writer?.abort?.()}catch{}
        try{await remove(dir,hash)}catch{}
        throw error
      }
    },
    async remove(hash){
      await remove(await root(),hash)
    }
  },maxBytes)
  // Opening a namespace is much cheaper than enumerating and hashing it.
  // Do not expose the directory or weaken the normal per-file checks.
  store.ready=async()=>{
    if(store.resourceStats().disposed)throw Error('asset store disposed')
    const dir=await root()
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
function url(base,sha256,encoding){
  const suffix=encoding==='br'?'.br':encoding==='gzip'?'.gz':''
  return base.replace(/\/$/,'')+'/'+key(sha256)+'.bin'+suffix
}

// Deadlines must also settle when a custom fetch ignores AbortSignal, the
// body reader hangs, or a native task fails to call either callback.
function checkedReader(base,{timeout=15000,maxChunkBytes=512*1024,digest},open){
  return async (part,loaderDigest=sha256)=>{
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
        resolve=reject=chunk=null
        fn(value)
      }
      stop=()=>{
        if(ended)return
        const cancelled=signal?.aborted
        const error=Error(cancelled?'request aborted':'request timed out (timeout '+timeout+' ms)')
        error.name=cancelled?'AbortError':'TimeoutError'
        finish(reject,error)
        try{cancel?.()}catch{}
      }
      signal?.addEventListener('abort',stop)
      if(signal?.aborted){stop();return}
      timer=setTimeout(stop,timeout)
      const attach=fn=>{if(ended)fn();else cancel=fn}
      open(path,{bytes,encoding,timeout,attach}).then(data=>{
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
      if(timer!==undefined)clearTimeout(timer)
      signal?.removeEventListener('abort',stop)
      // An ignored read or digest may still own a promise reaction.
      stop=timer=cancel=signal=verify=null
    }
  }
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
      if(response?.status!==200)throw Error('HTTP '+response?.status)
      if(response.bodyUsed||body?.locked){
        body=null
        throw TypeError('response already consumed or locked')
      }
      if(typeof body?.getReader!=='function'){
        if(requireStream)throw Error('stream unavailable')
        // A cross-origin response may hide Content-Encoding from script.
        const headers=response.headers
        if(response.type!=='cors'&&(!encoding||encoding==='identity')&&typeof headers?.get==='function'){
          const coding=headers.get('Content-Encoding')
          if((!coding||coding==='identity')&&Number(headers.get('Content-Length'))>bytes)
            throw Error('oversized chunk')
        }
        if(typeof response.arrayBuffer!=='function')throw TypeError('expected binary response')
        onMode?.('buffered','no-reader')
        checkRequest()
        return binary(await response.arrayBuffer())
      }
      reader=body.getReader()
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

// Inject the default import from 'wx'. Like fetch without a stream this
// buffers a complete reply. Use small objects from controlled origins.
export function inkReader(base,wx,options={}){
  return checkedReader(base,options,async(path,{timeout,attach})=>{
    const response=await new Promise((resolve,reject)=>{
      const task=wx.request({url:path,method:'GET',responseType:'arraybuffer',timeout,
        success:resolve,fail:()=>reject(Error('request failed'))})
      attach(()=>task?.abort?.())
    })
    if(response?.statusCode!==200)throw Error('HTTP '+response?.statusCode)
    return binary(response.data)
  })
}
