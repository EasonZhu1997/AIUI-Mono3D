import {AssetLoader,AssetSlot} from '../../lib/assets.js'
import {openAssetStore,webReader} from '../../lib/asset-io.js'
import {createResourceBudget} from '../../lib/resource-budget.js'

// This session owns its reader and store. Reopen the namespace only after
// awaiting budget.dispose(), so a previous writer can finish its commit.
export async function openAssetSession({manifest,version,base,builtin,initial,storage,
  fetch,encodings,events,limitBytes=8*1024*1024}){
  const managedKeys=manifest.assets.flatMap(asset=>asset.chunks.map(chunk=>chunk.sha256))
  let mode,loader
  const store=await openAssetStore(storage,{managedKeys,memoryBytes:Math.min(limitBytes,4*1024*1024),
    onMode:value=>{mode=value}})
  const slot=new AssetSlot(initial)
  let read
  try{
    read=webReader(base,{fetch})
    loader=new AssetLoader(manifest,{version,builtin,store,read,encodings})
    const budget=createResourceBudget([
      {kind:'slot',resource:slot},{kind:'loader',resource:loader},
      {kind:'io',resource:read},{kind:'store',resource:store}
    ],{limitBytes,events})
    return {slot,loader,budget,mode}
  }catch(error){
    slot.dispose()
    await loader?.dispose()
    read?.dispose()
    await store.dispose()
    throw error
  }
}
