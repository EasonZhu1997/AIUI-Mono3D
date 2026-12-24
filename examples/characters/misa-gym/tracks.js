import {AssetLoader,AssetSlot} from '../../../lib/assets.js'
import {webReader,inkReader} from '../../../lib/asset-io.js'
import {characterTag,misaSlots} from '../../../lib/character.js'

// Never execute bytes supplied by a chunk reader. Only packaged, versioned
// Wasm is instantiated, and optional external data is limited to raw poses.
async function internal(id,meta,read){
  const bytes=new Uint8Array(await read(id))
  const pin=meta.files[id]
  if(bytes.length!==pin.bytes||characterTag(bytes)!==pin.tag)throw Error('Motion mismatch')
  const result=await WebAssembly.instantiate(bytes,{})
  return (result.instance||result).exports
}
async function forms(meta,read){
  const w=await internal('taichi',meta,read)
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
  const transport=readChunk||(base&&(wx?inkReader(base,wx):webReader(base)))
  let loader,source,closed=false,epoch=0
  async function setup(){
    const builtin={}
    const memory=transport?null:(await internal('motion',meta,read)).memory.buffer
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
  function cancel(){epoch++;slot.cancel()}
  function ready(track,bytes){
    if(bytes.length!==track.frames*1344)throw RangeError('Clip size')
    return row=>new Float32Array(bytes.buffer,bytes.byteOffset+row*1344,336)
  }
  return {
    cancel,
    stats:()=>loader?{...loader.stats}:null,
    async select(track){
      cancel()
      const token=epoch
      if(closed)return
      const id=track.id
      if(cache.has(id))return cache.get(id)
      let sample
      if(id==='taichi')sample=await forms(meta,read)
      else{
        if(!source)source=setup().catch(err=>{source=null;throw err})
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
      closed=true;cancel();slot.reset();cache.clear()
      loader=source=null
    }
  }
}
