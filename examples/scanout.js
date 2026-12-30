import {bindFrame} from '../lib/host-submit.js'
import {bindDisplay} from '../lib/host-capabilities.js'

// A narrow put is safe only after a completed upload whose margins were
// transparent AND when the new raster also proves this. The whole frame
// still exists in the original renderer. One copy, one put, one flush.
export function scanout(ctx,{host,exclusive,retained,synchronous,valid=()=>true}={},inset=0){
  const bind=host?.bindContext??null,bound=typeof bind==='function'
  const binding=bindDisplay(ctx,host,{imageDataView:false,drawImage:false,fillRect:false,
    beginPath:false,setTransform:false,createPattern:false,desynchronized:false},bind)
  const caps=binding.capabilities
  if(caps?.putImageData===false||typeof ctx.putImageData!=='function')throw Error('Canvas upload')
  let epoch=0,clean=false,short=null,full=null,blocked=false,lastRows=null
  // Optional row bands, keyed by height. Only used when write() is given rows.
  const bands=new Map()
  function current(t){
    if(t===epoch&&!valid()&&t===epoch)invalidate()
    return t===epoch
  }
  const args=[],send=!bound&&(!host?.probeContext||binding.submit)&&bindFrame(ctx,null,{},current).submit
  const submit=bound?(caps?.flush===false?null:()=>{
    const t=epoch,f=binding.submit
    if(current(t)&&f!=null)Reflect.apply(f,binding,args)
  }):send?()=>send(epoch):null
  const pending=synchronous===false||caps?.synchronous===false?new WeakSet():null
  const owned=!pending&&exclusive===true&&retained===true&&caps?.retained!==false&&caps?.exclusive!==false
  function invalidate(){epoch++;clean=false;lastRows=null}
  // The canvas outside `last` is transparent after an owned upload. The next
  // band must cover the old lit rows (to erase them) and the new ones.
  function bandFor(rows,last){
    const top=Math.max(0,Math.min(rows.top,last.top)>>4<<4)
    const bottom=Math.min(352,Math.max(rows.bottom,last.bottom,top+1)+15>>4<<4)
    return bottom-top>=352-16?null:{top,height:bottom-top}
  }
  // `rows` is optional: {top,bottom} pixel rows that bound every lit pixel of
  // `pixels` (Mono3D.litRows). Without it the behaviour is unchanged.
  function write(pixels,inside,rows){
    if(pixels?.byteLength!==480*352*4)throw RangeError('Canvas input')
    const token=++epoch
    const grid=rows&&owned&&!blocked&&lastRows?bandFor(rows,lastRows):null
    let top=grid?grid.top:inside&&owned&&!blocked&&clean?inset:0
    let height=grid?grid.height:352-2*top,banded=!!grid
    clean=false;lastRows=null
    const put=ctx.putImageData
    if(token!==epoch)return false
    for(;;){
      const size=480*height*4
      let frame=banded?bands.get(height):top?short:full
      try{
        if(!frame?.data.byteLength)frame=ctx.createImageData(480,height)
        if(token!==epoch)return false
        const dst=frame.data
        if(dst.byteLength!==size||dst.BYTES_PER_ELEMENT!==1||dst.buffer===pixels.buffer||
           (frame.width??frame.w??480)!==480||(frame.height??frame.h??height)!==height)
          throw RangeError('Canvas layout')
        if(token!==epoch)return false
        // A delayed receiver needs a fresh image. Even a synchronous
        // receiver may re-enter write() while consuming the old one.
        if(pending?.has(dst.buffer))throw RangeError('Canvas storage')
        pending?.add(dst.buffer)
        if(banded)bands.delete(height)
        else if(top)short=null
        else full=null
        dst.set(top||banded?pixels.subarray(1920*top,1920*top+size):pixels)
      }catch(error){
        if(token!==epoch)return false
        if(!top)throw error
        // Only fall back before a put. Never submit twice after a host error.
        blocked=true;short=null;bands.clear();top=0;height=352;banded=false
        continue
      }
      try{
        if(!current(token))return false
        put.call(ctx,frame,0,top)
        if(!current(token)){clean=false;return false}
        submit?.()
      }catch(error){
        if(token===epoch&&top){blocked=true;short=null;bands.clear()}
        throw error
      }
      if(token!==epoch){clean=false;return false}
      if(!pending){
        if(banded){
          bands.set(height,frame)
          if(bands.size>3)bands.delete(bands.keys().next().value)
        }else if(top)short=frame
        else full=frame
      }
      clean=!rows&&inside&&owned
      lastRows=rows&&owned&&!blocked?rows:null
      return true
    }
  }
  return {write,invalidate,
    flush(){
      const token=++epoch
      clean=false
      lastRows=null
      submit?.()
      return token===epoch
    }}
}
