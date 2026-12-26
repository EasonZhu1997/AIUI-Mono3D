// Opt-in Ink Web adapter. Bind after openBundle, before an action request.
// Only pins from the installed, verified bundle may address this namespace.
// The bridge never fetches, accepts paths, or executes downloaded content.
import {opfsStore} from '../../lib/asset-io.js'
import {cacheChannel,encodeBody,decodeBody} from './ink-cache.js'

export async function connectActionCache(view,manifest,{storage,maxBytes=4*1024*1024}={}){
  if(manifest?.schema!==cacheChannel||manifest.chunkBytes!==65536)throw Error('Invalid cache manifest')
  const pins=new Map()
  for(const asset of manifest.assets)for(const {sha256,bytes} of asset.chunks){
    if(!/^[a-f0-9]{64}$/.test(sha256)||!Number.isInteger(bytes)||bytes<1||bytes>65536||
        (pins.has(sha256)&&pins.get(sha256)!==bytes))throw Error('Invalid cache pin')
    pins.set(sha256,bytes)
  }
  const session=crypto.randomUUID()
  if(storage===undefined)try{storage=navigator.storage}catch{}
  const store=opfsStore(storage,{directory:'mono3d-actions',maxChunkBytes:65536,maxBytes})
  try{await store.ready()}
  catch{await store.dispose();return null}
  const previous=view.onMessage
  let closed=false,active=0
  async function run({op,hash,data}){
    if(op==='usage')return store.usage()
    const n=pins.get(hash)
    if(!n)throw Error('Unlisted chunk')
    if(op==='get'){
      const bytes=await store.get(hash,n)
      return bytes?encodeBody(bytes):null
    }
    if(op==='put')return store.put(hash,decodeBody(data,n))
    throw Error('Unknown cache operation')
  }
  async function receive(event){
    const msg=event.data
    if(event.origin!=='ink-js'||msg?.channel!==cacheChannel)return previous?.(event)
    if(closed||msg.session!==session||!Number.isSafeInteger(msg.id))return
    const reply={id:msg.id,session}
    try{
      if(++active>6)throw Error('Cache busy')
      reply.value=await run(msg)
    }catch(error){reply.error=error?.code==='ASSET_DIGEST'?'ASSET_DIGEST':true}
    finally{active--}
    // A close can race an asynchronous directory operation. Never leave
    // an unhandled rejection in the SDK's fire-and-forget message handler.
    try{if(!closed&&!view.isDestroyed())view.dispatchMessageEvent(reply,cacheChannel)}
    catch{await dispose().catch(()=>{})}
  }
  function dispose(){
    closed=true
    if(!view.isDestroyed()&&view.onMessage===receive)view.onMessage=previous
    return store.dispose()
  }
  try{
    view.onMessage=receive
    view.dispatchMessageEvent({op:'bind',session},cacheChannel)
  }catch(error){await dispose();throw error}
  return {dispose,usage:store.usage,stats:()=>({active,closed})}
}
