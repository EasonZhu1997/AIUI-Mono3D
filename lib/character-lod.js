// Optional sidecar for trusted ABI 1 character assets. The original actor
// stays with its owner. No asset reads or topology work occur in select().
import {CharacterRack,characterABI,characterTag} from './character.js'
import {selectLod,validateLodTiers} from './lod-selection.js'

export const characterLodVersion=1

// Bind the ordered thresholds and the complete packed identities, including
// the unchanged base. As with characterTag, this detects asset mixups. It
// does not authenticate untrusted modules. All descriptor strings are ASCII.
export function characterLodTag(base,levels){
  const key=d=>[d.id,d.abi,d.rig,d.scale,d.groups,d.slots,d.vertices,d.faces,
    d.bytes,d.tag,d.sha256,d.meshBytes,d.meshTag,d.meshSha256]
  const text=JSON.stringify([characterLodVersion,key(base),
    levels.map(t=>[t.ratio,t.enter,t.exit,key(t.descriptor)])])
  return characterTag(Uint8Array.from(text,c=>c.charCodeAt(0)))
}

function readLevels(base,lod){
  if(lod==null)return []
  if(lod.version!==characterLodVersion||lod.source!==base.id||base.abi!==characterABI)
    throw Error('Character LOD version or source')
  validateLodTiers(lod.levels)
  let previous=base
  const levels=lod.levels.map(({ratio,enter,exit,descriptor:d},i)=>{
    if(!d||d.id!==base.id+'-lod'+(i+1)||d.abi!==base.abi||d.scale!==base.scale||
       d.rig!==base.rig||d.groups!==base.groups||
       !Number.isSafeInteger(d.faces)||d.faces<1||d.faces>=previous.faces||
       !Number.isSafeInteger(d.vertices)||d.vertices<3||d.vertices>previous.vertices||
       !Array.isArray(d.slots)||d.slots.length!==base.slots.length||base.slots.some((s,j)=>s!==d.slots[j]))
      throw Error('Character LOD geometry')
    previous=d
    return {ratio,enter,exit,descriptor:{...d,slots:d.slots.slice()}}
  })
  if(characterLodTag(base,levels)!==lod.tag)throw Error('Character LOD mismatch')
  return levels
}

// Explicitly prepare the optional modules once, before playing. A missing
// file (null/undefined or ENOENT) leaves a gap. Bad bytes or a different
// model reject the whole optional set. Either way the base remains usable.
export function createCharacterLod(base,{lod,read,capacity=2}={}){
  if(!base?.descriptor||typeof base.frame!=='function'||!Number.isSafeInteger(capacity)||capacity<0)
    throw TypeError('Character LOD actor or capacity')
  const source=base.descriptor,tiers=readLevels(source,lod)
  if(tiers.length&&capacity&&typeof read!=='function')throw TypeError('Character LOD reader')
  const full=Object.freeze({level:0,actor:base})
  let available=[full],rack,job,disposed=false

  function pressure(){
    rack?.dispose()
    rack=job=null
    available.length=1
  }
  // A host may replace the actor behind a stable handle. Optional tiers
  // belong to the original immutable descriptor, including in-flight reads.
  function bound(){
    if(base.descriptor===source)return true
    if(rack)pressure()
    return false
  }
  async function loadTiers(owner){
    const ready=[full]
    try{
      for(let i=0;i<tiers.length&&owner.cache.size<capacity;i++){
        const {descriptor,enter,exit}=tiers[i]
        try{
          if(!await owner.select(descriptor.id))return false
        }catch(error){
          if(owner!==rack||!bound())return false
          if(error?.code==='ENOENT')continue
          throw error
        }
        if(owner!==rack||!bound())return false
        ready.push(Object.freeze({level:i+1,enter,exit,actor:owner.current}))
      }
      available=ready
      return ready.length>1
    }catch(error){
      if(owner!==rack)return false
      pressure()
      throw error
    }
  }
  return {
    prepare(){
      if(disposed||!capacity||!tiers.length||!bound())return Promise.resolve(false)
      if(!job){
        rack=new CharacterRack(tiers.map(t=>t.descriptor),async d=>{
          const data=await read(d.id)
          if(data==null)throw Object.assign(Error('Missing character LOD'),{code:'ENOENT'})
          return data
        },{capacity})
        job=loadTiers(rack)
      }
      return job
    },
    // Commit the returned choice only after a successful canvas upload.
    // After pressure a stale previous choice naturally starts at full detail.
    select(projectedPixels,previous=full){
      if(disposed)throw Error('Disposed character LOD')
      bound()
      const index=Math.max(0,available.indexOf(previous))
      return available[selectLod(available,projectedPixels,index)]
    },
    full,
    get loaded(){return available.length-1},
    pressure,
    dispose(){pressure();disposed=true;read=null}
  }
}
