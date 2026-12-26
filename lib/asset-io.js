// Optional Web and Ink adapters. Importing this module opens no files or sockets.
export async function sha256(bytes){
  const subtle=globalThis.crypto?.subtle
  if(typeof subtle?.digest!=='function')throw Error('SHA-256 unavailable')
  const hash=await subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
}

const hex=/^[a-f0-9]{64}$/
function key(hash){
  if(typeof hash!=='string'||!hex.test(hash))throw RangeError('invalid content key')
  return hash
}

// One writer per namespace. Keep existing offline assets on a full volume.
// Enumerate the namespace once on first write, including after a cold restart.
function bounded(files,maxBytes){
  if(!Number.isSafeInteger(maxBytes)||maxBytes<0)throw RangeError('invalid cache budget')
  let sizes,used=0,tail=Promise.resolve()
  function queue(fn){
    const result=tail.then(fn)
    tail=result.catch(()=>{sizes=null})
    return result
  }
  async function index(){
    if(sizes)return
    sizes=await files.list()
    used=0
    for(const n of sizes.values())used+=n
  }
  return {
    maxBytes,
    usage:()=>queue(async()=>{await index();return used}),
    get:(hash,n)=>files.get(key(hash),n),
    put(hash,data){
      key(hash)
      return queue(async()=>{
        await index()
        const next=used-(sizes.get(hash)||0)+data.byteLength
        if(next>maxBytes)return false
        await files.put(hash,data)
        sizes.set(hash,data.byteLength)
        used=next
        return true
      })
    },
    remove(hash){
      key(hash)
      return queue(async()=>{
        await files.remove(hash)
        if(sizes){used-=sizes.get(hash)||0;sizes.delete(hash)}
      })
    }
  }
}

export function memoryStore({maxBytes=4*1024*1024}={}){
  const data=new Map()
  return bounded({
    list:()=>new Map(Array.from(data,([k,v])=>[k,v.byteLength])),
    get(hash,n){
      const bytes=data.get(hash)
      return bytes&&bytes.byteLength===n?new Uint8Array(bytes):null
    },
    put:(hash,bytes)=>data.set(hash,new Uint8Array(bytes)),
    remove:hash=>data.delete(hash)
  },maxBytes)
}

export function opfsStore(storage,{maxBytes=16*1024*1024,directory='mono3d-assets'}={}){
  if(typeof directory!=='string'||!/^[a-z0-9_-]{1,64}$/i.test(directory))throw RangeError('cache directory')
  let pending
  async function root(){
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
  return bounded({
    async list(){
      const dir=await root(),sizes=new Map()
      // Ink exposes a synchronous iterator, browsers an asynchronous one.
      for await(const name of dir.keys()){
        if(hex.test(name))sizes.set(name,(await snapshot(dir,name)).size)
      }
      return sizes
    },
    async get(hash,n){
      try{
        const file=await snapshot(await root(),hash)
        if(file.size!==n)return null
        return new Uint8Array(await file.arrayBuffer())
      }catch(error){
        if(error.name==='NotFoundError')return null
        throw error
      }
    },
    async put(hash,data){
      const dir=await root(),file=await dir.getFileHandle(hash,{create:true})
      const writer=await file.createWritable()
      try{await writer.write(data);await writer.close()}
      catch(error){
        try{await writer.abort?.()}catch{}
        throw error
      }
    },
    async remove(hash){
      await (await root()).removeEntry(hash,{recursive:false})
    }
  },maxBytes)
}

// Optional HTTP transports
function url(base,{sha256,encoding}){
  const suffix=encoding==='br'?'.br':encoding==='gzip'?'.gz':''
  return base.replace(/\/$/,'')+'/'+key(sha256)+'.bin'+suffix
}

function deadline(signal,timeout,stop){
  if(!Number.isSafeInteger(timeout)||timeout<1)throw RangeError('invalid timeout')
  const timer=setTimeout(stop,timeout)
  signal?.addEventListener('abort',stop)
  if(signal?.aborted)stop()
  return ()=>{clearTimeout(timer);signal?.removeEventListener('abort',stop)}
}

// Limit DECODED bytes. Content-Length normally refers to the compressed body.
// Never set the browser-controlled Accept-Encoding or decompress a second time.
export function webReader(base,{fetch:request=globalThis.fetch,timeout=15000}={}){
  return async part=>{
    const controller=new AbortController()
    const done=deadline(part.signal,timeout,()=>controller.abort())
    try{
      const response=await request(url(base,part),{signal:controller.signal})
      if(response.status!==200){
        controller.abort()
        throw Error('HTTP '+response.status)
      }
      if(!response.body?.getReader)return new Uint8Array(await response.arrayBuffer())
      const reader=response.body.getReader()
      try{
        const out=new Uint8Array(part.bytes)
        let at=0
        for(;;){
          const {done,value}=await reader.read()
          if(done)break
          if(value.byteLength>out.length-at)throw Error('oversized chunk')
          out.set(value,at)
          at+=value.byteLength
        }
        if(at!==out.length)throw Error('short chunk')
        return out
      }catch(error){
        try{await reader.cancel()}catch{}
        throw error
      }finally{reader.releaseLock()}
    }finally{done()}
  }
}

// Inject the default import from 'wx'. This transport buffers one whole reply.
// Keep objects small and use webReader where the host supports streamed fetch.
export function inkReader(base,wx,{timeout=15000}={}){
  return part=>new Promise((resolve,reject)=>{
    let task,settled=false,done
    function finish(error,bytes){
      if(settled)return
      settled=true
      done?.()
      if(error)reject(error)
      else resolve(bytes)
    }
    done=deadline(part.signal,timeout,()=>{
      finish(Error('request aborted or timed out'))
      task?.abort()
    })
    if(settled){done();return}
    try{
      task=wx.request({url:url(base,part),method:'GET',responseType:'arraybuffer',timeout,
        success({statusCode,data}){
          if(statusCode!==200||!(data instanceof ArrayBuffer))finish(Error('invalid response '+statusCode))
          else finish(null,new Uint8Array(data))
        },
        fail:()=>finish(Error('request failed'))
      })
    }catch(error){finish(error)}
  })
}
