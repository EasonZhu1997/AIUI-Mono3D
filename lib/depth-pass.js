import {focalFor} from './mono3d.js'
import {createLighting} from './lighting.js'
import {drawDepthSegment} from './lighting-lines.js'
import {createDepthTubes,drawDepthTube,tubeBytes} from './depth-tubes.js'
import {depthOutline} from './outline.js'

export {tubeBytes}

// Snapshot numeric controls rather than trusting an object's identity. In
// particular, mutable light directions and clip rectangles can change while
// the pose key and all the application-owned revision counters stay fixed.
function controls(shader,lighting,outline){
  let rig=null,ink=null
  if(lighting){
    if(!shader||!Array.isArray(lighting.lights))throw RangeError('Depth pass lighting or capacity')
    const {ambient,space='model'}=lighting
    rig={shader,ambient,space,lights:lighting.lights.map(light=>Array.from(light))}
  }
  if(outline){
    const {green=245,jump=.04,clip=[0,0,480,352],rasterOnly=true}=outline
    ink={green,jump,clip:Array.from(clip),rasterOnly}
  }
  return {rig,ink}
}
function controlKey({rig,ink},focal,scale,generation){
  const key=[focal,scale,generation,!!rig,!!ink]
  if(rig){
    key.push(rig.ambient,rig.space,rig.lights.length)
    for(const light of rig.lights){
      if(light.length!==4)throw RangeError('directional light')
      key.push(...light)
    }
  }
  if(ink)key.push(ink.green,ink.jump,ink.rasterOnly,...ink.clip)
  return key
}

function equalControls(a,b){
  return a&&a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]))
}

// The pass owns one entire renderPose call. A single dedicated RasterCache
// may be supplied by the application. Disposing it remains the caller's
// responsibility, as with Mono3D.renderPose. No Wasm views survive
// here between frames. Mesh vertices and the tube/segment arena are loans.
export function createDepthPass(renderer,{capacity=0}={}){
  if(!Number.isSafeInteger(capacity)||capacity<0)throw RangeError('Depth pass capacity')
  let shader=capacity?createLighting(capacity):null
  let previous=null,active=null,busy=false

  function lens(focal){
    if(!active)throw Error('Draw inside depth pass')
    if(focal!==undefined&&focal!==active.focal)throw RangeError('Depth pass focal mismatch')
    return active.focal
  }
  const pass={
    get capacity(){return capacity},
    // A mesh stage can restore its first layers only inside this renderer's
    // empty pass. Use the actual light snapshot, not another read of mutable
    // controls. Ink runs after the last layer and is never in that snapshot.
    meshPrefixKey(owner){
      if(!active||owner!==renderer)return null
      return controlKey({rig:active.rig},active.focal,renderer.scale,0)
    },
    draw(mesh,matrix,focal){
      const projection=lens(focal)
      renderer.draw(mesh,matrix,projection,active.rig)
    },
    segment(segment,matrix,focal){
      return drawDepthSegment(renderer,segment,matrix,lens(focal))
    },
    tube(tube,matrix,focal){
      return drawDepthTube(renderer,tube,matrix,lens(focal))
    },
    tubes(n,focal,vertices){
      if(!renderer)throw Error('Disposed depth pass')
      return createDepthTubes(pass,n,focal,vertices)
    },
    renderPose(cache,frame,state,draw,{scale=1,width=480,height=352,focal=focalFor(),
      lighting,outline,warm=false,cacheSamples=true}={}){
      if(!renderer)throw Error('Disposed depth pass')
      if(busy)throw Error('Nested depth pass')
      if(typeof draw!=='function')throw TypeError('Pose callback')
      if(scale!==1&&scale!==2||width!==480||height!==352||
         !Number.isFinite(focal)||!(Math.fround(focal)>0)||!Number.isFinite(Math.fround(focal*scale)))
        throw RangeError('Depth pass dimensions or focal length')
      if(warm&&(!cache||scale!==1||frame?.from))return false
      busy=true
      try{
        const settings=controls(shader,lighting,outline)
        settings.focal=focal
        if(settings.ink&&settings.ink.clip.length!==4)throw RangeError('outline settings')
        let domain=state
        if(cache&&!frame?.from&&(scale===1||cacheSamples===true)){
          const generation=state?.generation
          if(generation==null||typeof generation==='number'&&!Number.isFinite(generation))
            throw RangeError('Raster state')
          const key=controlKey(settings,focal,scale,generation)
          if(!equalControls(previous,key)){
            if(warm)return false
            previous=key
          }
          // Preserve all other RasterCache validation and domain checks.
          // A private token prevents aliasing with direct renderPose calls.
          domain={...state,generation:previous}
        }
        return renderer.renderPose(cache,frame,domain,()=>{
          active=settings
          try{
            if(draw(pass)?.then)throw TypeError('Synchronous render required')
          }finally{active=null}
          if(settings.ink)depthOutline(renderer,settings.ink)
        },{scale,warm,cacheSamples})
      }finally{busy=false}
    },
    stats(){return {normalBytes:shader?.bytes??0,disposed:!renderer}},
    dispose(){
      if(busy)throw Error('Active depth pass')
      renderer=shader=previous=null
    }
  }
  return pass
}
