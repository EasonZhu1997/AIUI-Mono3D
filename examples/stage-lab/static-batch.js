// Optional Mono3D helper for static geometry only. The caller reserves
// [start,end) before scratch, and owns begin / finish / canvas submission.
import {Mono3D} from '../../lib/mono3d.js'

export function staticMeshes(core,parts,{start,end,batch=false}={}){
  if(!(core instanceof Mono3D)||!Array.isArray(parts)||!parts.length||
     typeof batch!=='boolean'||!Number.isSafeInteger(end)||end<=start||
     end>core.scratch||!core.meshSpan(start,end,4))throw RangeError('Static mesh arena')
  const buffer=core.memory.buffer
  let bytes=0,points=0
  const meshes=Array.from(parts,part=>{
    if(!part||Object.keys(part).some(k=>!['vertices','indices','solid','offset'].includes(k)))
      throw TypeError('Static geometry only')
    const {vertices,indices,solid=0,offset=[0,0,0]}=part
    if(!(vertices instanceof Float32Array)||!(indices instanceof Uint16Array)||
       vertices.buffer===buffer||indices.buffer===buffer||
       !vertices.length||vertices.length%4||vertices.length>65536*4||
       !indices.length||indices.length%3||!Number.isInteger(solid)||solid<0||
       solid>indices.length||solid%3||!Array.isArray(offset)||offset.length!==3||
       !offset.every(Number.isFinite))throw RangeError('Static mesh format')
    bytes+=vertices.byteLength+indices.byteLength
    if(bytes>end-start)throw RangeError('Static mesh capacity')
    const count=vertices.length/4
    points+=count
    return {vertices,indices,solid,offset,count}
  })
  const source=new Float32Array(points*4),indexStart=start+source.byteLength
  const addresses=new Uint16Array((bytes-source.byteLength)/2)
  const draws=[]
  let at=0,next=0,group
  for(const {vertices,indices,solid,offset,count} of meshes){
    // Do not reorder triangles. The CPU kernel culls only a solid prefix.
    if(!batch||!group||group.count+count>65536||solid&&group.solid<group.length){
      group={vertices:start+at*4,indices:indexStart+next*2,count:0,length:0,solid:0}
      draws.push(group)
    }
    // An offset is part of the static source, rounded once to f32 for BOTH
    // paths. A per-object matrix cannot be factored out of a Wasm projection.
    for(let i=0;i<vertices.length;i+=4){
      for(let j=0;j<3;j++){
        source[at++]=vertices[i+j]+offset[j]
        if(!Number.isFinite(source[at-1]))throw RangeError('Static position')
      }
      const g=vertices[i+3]
      if(!(g>=0&&g<=255))throw RangeError('Static intensity')
      source[at++]=g
    }
    for(const i of indices){
      if(i>=count)throw RangeError('Static index')
      addresses[next++]=group.count+i
    }
    group.count+=count
    group.length+=indices.length
    group.solid+=solid
  }
  // Publish only after the entire input passes validation. draw() overwrites
  // projected vertices in place, including every distinct copy of a part.
  const work=new Float32Array(buffer,start,source.length)
  new Uint16Array(buffer,indexStart,addresses.length).set(addresses)
  return {draws:draws.length,bytes,sourceBytes:source.byteLength,
    draw(matrix,focal){
      if(!core.scale||core.memory.buffer!==buffer||!core.meshSpan(start,end,4))
        throw Error('Begin a frame with the original static mesh arena')
      work.set(source)
      for(const mesh of draws)core.draw(mesh,matrix,focal)
    }}
}
