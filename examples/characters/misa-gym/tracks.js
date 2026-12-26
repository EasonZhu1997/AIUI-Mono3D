import {AssetLoader,AssetSlot} from '../../../lib/assets.js'
import {webReader,inkReader} from '../../../lib/asset-io.js'
import {characterTag,misaSlots} from '../../../lib/character.js'

// Never execute bytes supplied by a chunk reader. Only packaged, versioned
// Wasm is instantiated, and optional external data is limited to raw poses.
async function internal(pin,input){
  const bytes=new Uint8Array(input)
  if(bytes.length!==pin.bytes||characterTag(bytes)!==pin.tag)throw Error('Motion mismatch')
  const result=await WebAssembly.instantiate(bytes,{})
  return (result.instance||result).exports
}
// The host's whole-file reader has no abort contract. Detach its waiters
// without retaining the gym or decoding bytes that arrive after cancellation.
function pendingMotion(id,pin,input){
  const job={id}
  job.ready=new Promise((resolve,reject)=>{
    job.cancel=()=>{job.cancelled=true;resolve()}
    input.then(bytes=>job.cancelled?undefined:internal(pin,bytes)).then(resolve,reject)
  })
  return job
}
function forms(meta,w){
  if(meta.tracks[0].frames!==9450||meta.tracks[0].fps!==30)throw Error('Tai Chi timeline')
  w.init()
  const compact=new Float32Array(w.memory.buffer,w.sample(0),324)
  let last=-1,pose
  return row=>{
    if(last===row)return pose
    w.sample(row)
    // Keys outlive the decoder's scratch buffer. Slot 17 has no geometry.
    pose=new Float32Array(336)
    pose[204]=pose[209]=pose[214]=1
    for(let j=0;j<27;j++)pose.set(compact.subarray(j*12,j*12+12),misaSlots[j]*12)
    last=row
    return pose
  }
}

export function gymTracks(meta,read,{base,wx,readChunk,store,digest,offline=false}={}){
  const slot=new AssetSlot(null),cache=new Map()
  const transport=readChunk||(base&&(wx?inkReader(base,wx,{digest}):webReader(base,{digest})))
  let loader,source,pending,closed=false,epoch=0
  function setup(memory){
    const builtin={}
    let end=0
    for(const t of meta.tracks.slice(1)){
      if(t.offset!==end||!Number.isSafeInteger(t.frames)||t.frames<2||
         !Number.isFinite(t.fps)||t.fps<=0||t.fps>120)throw Error('Motion track')
      end+=t.frames*1344
      if(end>meta.files.motion.bytes)throw RangeError('Motion capacity')
      if(memory)builtin[t.id]=new Uint8Array(memory,t.offset,t.frames*1344)
    }
    if(closed)return
    // Older engines may lack one of these capabilities. Only immutable,
    // packaged poses can use that fallback. External bytes always need SHA.
    if(transport||typeof AbortController==='function'&&(digest||globalThis.crypto?.subtle?.digest)){
      loader=new AssetLoader(meta.manifest,{version:meta.version,read:transport,builtin,
        store,digest,retries:0,concurrency:2,maxBytes:2*1024*1024})
    }
    return builtin
  }
  function replace(file){
    const token=++epoch
    // A switch between clips in the same package can share the cold read.
    // Explicit cancellation, pressure or disposal always retires it.
    if(pending&&pending.id!==file){
      pending.cancel()
      pending=null
    }
    slot.cancel()
    return token
  }
  function cancel(){replace()}
  function ready(track,bytes){
    if(bytes.length!==track.frames*1344)throw RangeError('Clip size')
    return row=>new Float32Array(bytes.buffer,bytes.byteOffset+row*1344,336)
  }
  return {
    cancel,
    stats:()=>loader?{...loader.stats,...loader.resourceStats()}:null,
    pressure(){
      if(closed)return
      cancel()
      slot.reset()
      cache.clear()
      return loader?.pressure()
    },
    async select(track){
      if(closed)return
      const id=track.id,cached=cache.get(id)
      const file=id==='taichi'?id:!transport&&!source?'motion':null
      const token=replace(cached?null:file)
      if(token!==epoch)return
      if(cached)return cached
      let sample
      if(file){
        let job=pending
        if(!job){
          const input=Promise.resolve().then(()=>job.cancelled?undefined:read(file))
          pending=job=pendingMotion(file,meta.files[file],input)
        }
        let w
        try{w=await job.ready}catch(err){
          if(token!==epoch)return
          throw err
        }finally{
          if(pending===job)pending=null
        }
        if(token!==epoch)return
        if(file==='taichi')sample=forms(meta,w)
        else source=Promise.resolve(setup(w.memory.buffer))
      }
      if(id!=='taichi'){
        if(!source)source=Promise.resolve(setup())
        // Keep the existing async boundary. A selection started by an abort
        // callback must outlive the outer slot reset and pressure sweep.
        const builtin=await source
        if(token!==epoch)return
        if(loader){
          await slot.select(loader,id,{offline:offline||!transport,prepare:b=>ready(track,b)})
          sample=slot.current
        }else sample=ready(track,builtin[id])
      }
      if(token!==epoch)return
      cache.set(id,sample)
      return sample
    },
    dispose(){
      if(closed)return
      closed=true;cancel();slot.dispose();cache.clear()
      const done=loader?.dispose()
      loader=source=null
      return done
    }
  }
}
