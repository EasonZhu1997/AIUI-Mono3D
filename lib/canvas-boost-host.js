import {bindDisplay,boundSubmit,probeTiming,openTile,tryPattern} from './host-capabilities.js'

// The pinned renderer requires explicit page submission and requests native
// surfaces by calling getContext on its host. Keep its scheduling, ownership
// checks and draw targets intact, including on non-extensible Ink contexts.
function boostTarget(screen,methods,submit,onMode,spare=false){
  return {
    native:screen,
    save:()=>screen.save(),
    restore:()=>screen.restore(),
    clearRect:(x,y,w,h)=>screen.clearRect(x,y,w,h),
    setTransform:(a,b,c,d,e,f)=>methods.setTransform?.(a,b,c,d,e,f),
    set globalAlpha(value){if('globalAlpha' in screen)screen.globalAlpha=value},
    set globalCompositeOperation(value){if('globalCompositeOperation' in screen)screen.globalCompositeOperation=value},
    beginPath:()=>methods.beginPath?.(),
    flush:()=>submit?.(),
    set fillStyle(value){
      // drawImage needs no colour reset on a sealed, blit-only surface.
      // Installing a pattern is mandatory and must fail into the fallback.
      if(typeof value!=='string'||'fillStyle' in screen||Object.isExtensible(screen))screen.fillStyle=value
    },
    fillRect:spare?null:methods.fillRect,
    createPattern:!spare&&methods.capabilities?.createPattern!==false&&methods.canSnapshot?
      tile=>tryPattern(screen,tile.source,onMode):null,
    drawImage:!spare&&methods.drawImage?(tile,x,y)=>methods.drawImage(tile.source,x,y):null
  }
}

export function adaptCanvasBoost(screen,host,methods=bindDisplay(screen,host),onMode){
  const submit=boundSubmit(methods)
  const context=boostTarget(screen,methods,submit,onMode)
  let bound,slots
  const timing=probeTiming(host)
  const create=timing.createCanvas
  timing.createCanvas=(w,h)=>{
    const source=create?.(w,h)
    if(!source)return null
    const buffer=openTile(source,methods.allowDesynchronized!==false,onMode)
    // Preserve identity when the host returns the mounted screen as a
    // "spare". Two slots sharing a real context must also compare equal.
    if(!buffer)throw Error('Incomplete offscreen context')
    if(buffer===screen)return {source,getContext:()=>context}
    // A native canvas factory may install the binder as it creates the
    // first spare. Decide ownership here, once per slot, not at page mount.
    // Never compare a raw slot against a facade from the same allocation.
    const bind=host?.bindContext,custom=typeof bind==='function'
    if(bound===undefined){bound=custom;slots=new WeakMap()}
    else if(custom!==bound)throw Error('Inconsistent offscreen binding')
    // A spare only needs the clean/submit operations. Consult the mask or
    // binder first. Even a typeof probe of a disabled native getter can fail.
    const requested={createPattern:false,putImageData:false,imageDataView:false,
      drawImage:false,fillRect:false,desynchronized:false}
    const binding=bindDisplay(buffer,host,requested,bind??null)
    if(typeof binding.beginPath!=='function'||typeof binding.setTransform!=='function')
      throw Error('Incomplete offscreen context')
    const send=boundSubmit(binding)
    if(!send)throw Error('Offscreen flush unavailable')
    // Keep one identity per native spare so alias checks cannot be bypassed.
    // Only the renderer sees the facade. Application draws use the real slot.
    let slot=slots.get(buffer)
    if(!slot){
      slot=boostTarget(buffer,binding,send,null,true)
      slots.set(buffer,slot)
    }
    return {source,getContext:()=>slot}
  }
  return {context,host:timing,submit,drawTarget:ctx=>ctx.native,
    resetTargets(){bound=slots=undefined}}
}
