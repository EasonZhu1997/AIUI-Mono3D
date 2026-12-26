// Offline only. Each rigid material group remains a separate patch. Copy
// the six original integer attributes of each retained endpoint verbatim.
import {inspectCharacter} from '../lib/character.js'
import {characterLodTag,characterLodVersion} from '../lib/character-lod.js'
import {buildLodLevels} from '../lib/lod.js'
import {packCharacter} from './character.mjs'

// Opt-in eye-v3 review values, in visible screen pixels at 480 x 352.
// Preserve at least three quarters of each rigid patch even at the
// coarsest level. A plane-error limit alone allows tangential silhouette loss.
export const eyeLodTiers=[{ratio:.85,enter:4096,exit:5184,maxPlaneError:.016},
  {ratio:.75,enter:1600,exit:2304,maxPlaneError:.024}]

function patch([,,values,indices]){
  const xyz=[],counts=new Map(),locked=new Set()
  for(let i=0;i<values.length;i+=6){
    xyz.push(values[i]/16000,values[i+2]/16000,values[i+4]/16000)
    if(!values[i+1]&&!values[i+3]&&!values[i+5])throw RangeError('Zero vertex normal')
  }
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i]*6,b=indices[i+1]*6,c=indices[i+2]*6
    const x=values[b]-values[a],y=values[b+2]-values[a+2],z=values[b+4]-values[a+4]
    const u=values[c]-values[a],v=values[c+2]-values[a+2],w=values[c+4]-values[a+4]
    if(y*w===z*v&&z*u===x*w&&x*v===y*u)throw RangeError('Degenerate character triangle')
    for(let j=0;j<3;j++){
      const p=indices[i+j],q=indices[i+(j+1)%3],key=Math.min(p,q)*65536+Math.max(p,q)
      counts.set(key,(counts.get(key)??0)+1)
    }
  }
  // Preserve all open / non-manifold seams. Group indices are uint16.
  for(const [key,count] of counts)if(count!==2){locked.add(key>>>16);locked.add(key&65535)}
  return {xyz,indices,locked}
}

export function buildCharacterLevels(groups,tiers){
  inspectCharacter(groups)
  const levels=buildLodLevels(groups.map(patch),tiers)
  return levels.map(({ratio,enter,exit,faces,meshes},i)=>{
    if(i&&faces>=levels[i-1].faces)throw RangeError('Character LOD did not reduce faces')
    const parts=i?meshes.map(({sources,indices},j)=>{
      const [slot,tone,values]=groups[j]
      return [slot,tone,sources.flatMap(k=>values.slice(6*k,6*k+6)),indices]
    }):groups
    return {ratio,enter,exit,faces,groups:parts}
  })
}

// The base is packed by the existing builder unchanged. The caller may
// keep using its matching published files and save just lod + files.
export function packCharacterLod(id,groups,tiers,options){
  if(typeof id!=='string'||!/^[-a-z0-9]+$/.test(id))throw RangeError('Character id')
  const [full,...reduced]=buildCharacterLevels(groups,tiers)
  const base=packCharacter(id,full.groups,options),files={}
  const levels=reduced.map(({ratio,enter,exit,groups:parts},i)=>{
    const {descriptor,bytes}=packCharacter(id+'-lod'+(i+1),parts,options)
    files[descriptor.id]=bytes
    return {ratio,enter,exit,descriptor}
  })
  const lod={version:characterLodVersion,source:id,levels,tag:characterLodTag(base.descriptor,levels)}
  return {base,lod,files}
}
