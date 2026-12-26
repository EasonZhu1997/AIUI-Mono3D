import {openAssetStore,inkReader,webReader} from '../../lib/asset-io.js'

// Read the negotiated URL first. A host that returns encoded bytes, or
// fails its decoder, can still ask for the identity-only sibling. Never
// send a synthetic Accept-Encoding or decompress an already decoded body.
export function motionReader(base,{wx,fetch,timeout,digest,identity=false,onAttempt}={}){
  let ink=false
  try{ink=typeof wx?.request==='function'}catch{}
  const make=root=>ink?inkReader(root,wx,{timeout,digest})
    :webReader(root,{fetch,timeout,digest})
  const automatic=make(base),raw=make(base+'/identity')
  return async(part,verify)=>{
    if(!identity){
      onAttempt?.('negotiated')
      try{return await automatic(part,verify)}
      catch(e){
        if(part.signal?.aborted||e?.name==='AbortError'||e?.name==='TimeoutError'||/^HTTP /.test(e?.message))throw e
      }
    }
    onAttempt?.('identity')
    return raw(part,verify)
  }
}

// Delay opening OPFS until an optional motion is requested. The packaged
// first action must work with no network, file access or crypto capability.
export function actionSource({base,wx,fetch,read,storage,digest,identity,timeout,hostCache,
    offline=!(base||read),maxBytes=4*1024*1024}={}){
  let pending,store,closed=false,mode='unused',fallback=null,disposal,epoch=0
  const counters={negotiated:0,identity:0}
  let remote=read
  function open(){
    if(closed)throw Error('Action store closed')
    if(!pending){
      if(hostCache?.store){
        mode='browser-opfs'
        return pending=Promise.resolve(store=hostCache.store)
      }
      if(storage===undefined)try{storage=globalThis.navigator?.storage}catch{}
      pending=openAssetStore(storage,{maxBytes,digest,directory:'mono3d-actions',
        onMode:(name,reason)=>{mode=name;fallback=reason}
      }).then(value=>store=value,error=>{pending=null;throw error})
    }
    return pending
  }
  async function close(bankClose){
    // A synchronous hook can return either of the two completions that
    // already depend on this close. Await every other host operation.
    const circular=value=>value===disposal||(bankClose!==undefined&&value===bankClose)
    // A synchronous bridge failure must still leave the store a chance
    // to finish pending writes and release its directory.
    try{
      const bridge=hostCache?.dispose()
      if(!circular(bridge))await bridge
    }finally{
      hostCache=null
      if(pending){
        const writes=(await pending).dispose()
        if(!circular(writes))await writes
      }
    }
  }
  const lazy={
    async get(hash,n){
      const token=epoch,current=await open()
      // Pressure may already have drained the bridge while open yielded.
      return token===epoch?current.get(hash,n):null
    },
    async put(hash,bytes){
      // A visibility change may clear RAM while a microtask waits for
      // the store. Never enqueue that stale write behind the clear.
      const token=epoch,current=await open()
      return token===epoch&&current.put(hash,bytes)
    },
    async remove(hash){
      const token=epoch,current=await open()
      if(token===epoch)return current.remove(hash)
    },
    stats:()=>store?.stats()??{bytes:0,peak:0}
  }
  return {
    assets:{store:lazy,offline,digest,readChunk(part,verify){
      if(offline||(!remote&&!base)||closed)throw Error('Action unavailable offline')
      if(!digest&&typeof globalThis.crypto?.subtle?.digest!=='function')throw Error('SHA-256 unavailable')
      if(!remote)remote=motionReader(base,{wx,fetch,digest,identity,timeout,
        onAttempt:mode=>counters[mode]++})
      return remote(part,verify)
    }},
    stats:()=>({mode,fallback,...counters,cacheBytes:lazy.stats().bytes,cachePeak:lazy.stats().peak,
      opening:!!pending&&!store,waiting:lazy.stats().pending??0,closed}),
    async usage(){
      if(!pending||closed)return 0
      const token=epoch,current=await open()
      if(token!==epoch)throw Object.assign(Error('Action usage cancelled'),{name:'AbortError'})
      return current.usage()
    },
    pressure(){epoch++;return store?.pressure()},
    dispose(bankClose=undefined){
      if(!closed){
        closed=true
        epoch++
        storage=remote=wx=fetch=read=null
        let finish
        disposal=new Promise(resolve=>{finish=resolve})
        finish(close(bankClose))
      }
      return disposal
    }
  }
}

// Optional diagnostics, kept out of the default first-frame path.
export function traceAction(event,stats,usage){
  console.log('M3ACTION '+JSON.stringify({event,...stats}))
  if(event==='ready')usage().then(bytes=>console.log('M3ACTION '+JSON.stringify({event:'usage',bytes})),
    ()=>console.log('M3ACTION {"event":"usage-error"}'))
}
