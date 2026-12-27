// A separate 1x viewer for a single ABI 1 character. Nothing here is
// imported by the gym, stage, stock eye player or their default bundles.
import {loadCharacter} from '../../../lib/character.js'
import {createCharacterLod} from '../../../lib/character-lod.js'
import {submitContext} from '../../../lib/host-capabilities.js'

// Manual orbit in degrees, pitch in radians, as in the two source APIs.
// Apply zoom to the projection only, leaving the source pose unchanged.
export function lodView(view,zoom,yaw,pitch){
  if(!Number.isFinite(zoom)||zoom<=0||zoom>4||!Number.isFinite(yaw)||!Number.isFinite(pitch))
    throw RangeError('Character view')
  const m=view.matrix,c=Math.cos(pitch),s=Math.sin(pitch)
  m.fill(0)
  m[0]=zoom;m[5]=zoom*c;m[6]=-zoom*s;m[9]=s;m[10]=c
  view.yaw=yaw
  return view
}

export async function openLodCanvas(ctx,{descriptor,lod,read,capacity}){
  if(descriptor?.scale!==1||typeof ctx?.putImageData!=='function'||typeof ctx.createImageData!=='function')
    throw TypeError('Expected a 1x character canvas')
  const base=await loadCharacter(descriptor,await read(descriptor.id))
  let levels,image
  try{
    levels=createCharacterLod(base,{lod,read,capacity})
    image=ctx.createImageData(480,352)
    if(image?.data?.byteLength!==480*352*4||image.data.BYTES_PER_ELEMENT!==1||
       (image.width??image.w??480)!==480||(image.height??image.h??352)!==352)
      throw RangeError('Character canvas size')
  }catch(error){base.dispose();throw error}

  const view={matrix:new Float32Array(12),yaw:0}
  let previous,area=480*352,epoch=0
  function pressure(){
    epoch++
    previous=null
    area=480*352
    levels.pressure()
  }
  return {
    prepare:levels.prepare,
    draw(pose,{zoom=1,yaw=0,pitch=0,original=false}={}){
      if(!image)throw Error('Disposed LOD canvas')
      lodView(view,zoom,yaw,pitch)
      // A synchronous host callback can draw a newer pose on this same
      // canvas. Only the latest draw may publish coverage or flush it.
      const token=++epoch,choice=original?levels.full:levels.select(area,previous)
      const pixels=choice.actor.frame(pose,view)
      // Only the actor is rendered, so alpha counts actual visible pixels
      // including clipping. A scene with props must supply actor-only area.
      let visible=0
      for(let i=3;i<pixels.length;i+=4)if(pixels[i])visible++
      if(epoch!==token)return false
      image.data.set(pixels)
      if(epoch!==token)return false
      ctx.putImageData(image,0,0)
      if(epoch!==token)return false
      submitContext(ctx)
      if(epoch!==token)return false
      previous=choice
      area=visible
      return {area,level:choice.level,faces:choice.actor.descriptor.faces,
        pending:!original&&levels.select(area,previous)!==previous}
    },
    pressure,
    dispose(){
      if(!image)return
      pressure()
      levels.dispose()
      base.dispose()
      image=ctx=null
    }
  }
}
