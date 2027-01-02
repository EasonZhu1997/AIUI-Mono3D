import {Misa360,misaLayout} from './misa.js'

// cpu.ts present(save) always leaves the complete color and depth planes.
// save requests a packed crop. On extreme projections either call can return
// a guarded band or zero (full frame). Keep both consumers on the same ABI.
export const eyeLayout=Object.freeze({...misaLayout,
  box:74000,packed:2540000,bandX:144,bandWidth:192})
const eyeBand=Object.freeze({x:eyeLayout.bandX,y:0,w:eyeLayout.bandWidth,h:eyeLayout.height})
const stripLimit=4*1024*1024
const directLimit=32*1024*1024

// requestCrop only permits a rectangle. Either request can produce a band
// or the full plane. No other return value is a pixel address.
function presentEye(wasm,row,yaw,pitch,zoom,requestCrop){
  const ptr=wasm.present(row,Math.cos(yaw),Math.sin(yaw),Math.cos(pitch),Math.sin(pitch),zoom,requestCrop)
  if(ptr===0||ptr===eyeLayout.packed||(requestCrop&&ptr===eyeLayout.box))return ptr
  throw RangeError('Unexpected eye present address')
}

function eyeBounds(ptr,box,rect){
  if(box.length!==4)throw RangeError('Eye rectangle detached')
  if(ptr===0)return
  if(ptr===eyeLayout.packed){
    if(eyeLayout.packed+4*eyeBand.w*eyeBand.h>box.buffer.byteLength)throw RangeError('Eye band storage')
    return eyeBand
  }
  const x=box[0],y=box[1],w=box[2],h=box[3]
  if(x<0||y<0||w<1||h<1||x+w>eyeLayout.width||y+h>eyeLayout.height||w*h>eyeBand.w*eyeBand.h)
    throw RangeError('Invalid eye rectangle')
  if(eyeLayout.packed+4*w*h>box.buffer.byteLength)throw RangeError('Eye rectangle storage')
  rect.x=x;rect.y=y;rect.w=w;rect.h=h
  return rect
}

// Optional adapter for a dedicated R2/B stage and a RasterCache. The owner
// initializes the Wasm instance and flushes the canvas after a submission.
// Retained mode requires exclusive planes AND a persistent canvas. Invalidate
// on any outside write, context loss, or detour through another renderer.
export class EyeRaster {
  constructor(ctx,wasm,cache,{retained=false,ImageData=null,delayed=false}={}){
    this.ctx=ctx
    this.wasm=wasm
    this.cache=cache
    this.retained=retained===true
    this.delayed=delayed===true
    this.ImageData=this.delayed?null:ImageData
    this.camera=[0,0,1]
    // present(save) has already packed the color crop. Only this exact
    // descriptor lends its temporary output to the synchronous cache save.
    this.rect={packedOffset:eyeLayout.packed}
    this.uploadBytes=this.submits=this.skips=0
    this.epoch=0
    this.cropPicture=(w,h)=>{
      if(this.noPictures||this.ImageData||typeof this.ctx.clearRect!=='function'||typeof WeakSet!=='function')return
      const token=this.epoch
      let picture
      try{picture=this.ctx.createImageData(w,h)}
      catch(error){
        if(token!==this.epoch)throw error
        if(!(error instanceof RangeError||error?.code==='ENOMEM'||error?.name==='OutOfMemoryError'))throw error
        this.cache.failure(error,'crop allocation',true)
        return
      }
      if(token!==this.epoch)return
      // grow(0) renews the Wasm buffer even on a fixed-size heap. The
      // rendered bytes survived but the borrowed key and planes did not.
      if(!this.pixels.byteLength){
        this.cache.evict()
        return
      }
      const data=picture?.data
      // Reject padded, copied, detached or pooled storage. A partial view
      // could pin a larger allocation than the budget accounts for.
      if(!ArrayBuffer.isView(data)||data.BYTES_PER_ELEMENT!==1||data!==picture.data||
         data.byteLength!==w*h*4||data.buffer.byteLength!==data.byteLength||
         !(data.buffer instanceof ArrayBuffer)||(picture.width??picture.w)!==w||(picture.height??picture.h)!==h){
        this.noPictures=true
        return
      }
      this.owners??=new WeakSet()
      if(this.owners.has(data.buffer)){
        this.noPictures=true
        this.cache.clear()
        return
      }
      this.owners.add(data.buffer)
      return picture
    }
    this.render=()=>{
      const camera=this.camera,a=camera[0],p=camera[1],token=this.epoch
      const ptr=presentEye(this.wasm,this.row,a,p,camera[2],true)
      if(token!==this.epoch)return
      const bounds=eyeBounds(ptr,this.box,this.rect)
      return bounds===eyeBand?Object.assign(this.rect,eyeBand):bounds
    }
  }
  set(frame,yaw,pitch,zoom){
    const id=frame?.clip?.id,row=frame?.row
    if(!Number.isInteger(id)||id<0||id>7||!Number.isInteger(row)||row<0||row>=(id===7?300:150)||
       !Number.isFinite(yaw)||!Number.isFinite(pitch)||!Number.isFinite(zoom)||zoom<=0||zoom>4)return false
    const {wasm,ctx}=this,mem=wasm.memory.buffer
    const {width,height,rgba,depth,box}=eyeLayout
    if(this.pixels?.buffer!==mem||!this.pixels.byteLength||this.state.geometry!==wasm||this.state.generation!==ctx){
      const pixels=new Uint8ClampedArray(mem,rgba,width*height*4)
      const bounds=new Int32Array(mem,box,4)
      const state={width,packedRect:this.rect,cropPicture:this.cropPicture,
        rgba:new Uint32Array(mem,rgba,width*height),depth:new Uint32Array(mem,depth,width*height),
        camera:this.camera,geometry:wasm,material:wasm,lighting:wasm,depthState:wasm,generation:ctx}
      this.pixels=pixels
      this.box=bounds
      this.state=state
      this.picture=this.owners=this.uploadView=this.fullData=null
      this.cropped=false
      this.valid=false
    }
    this.camera[0]=yaw;this.camera[1]=pitch;this.camera[2]=zoom
    this.row=id*150+row
    return true
  }
  warm(frame,yaw,pitch,zoom,ownsPlanes=null){
    if(!this.wasm||!this.set(frame,yaw,pitch,zoom))return false
    return this.cache.warm(frame,this.state,this.render,ownsPlanes)
  }
  draw(frame,yaw,pitch,zoom){
    if(!this.wasm)throw Error('Disposed eye raster')
    if(!this.set(frame,yaw,pitch,zoom))throw RangeError('Invalid eye sample')
    const retained=this.retained&&this.valid,prior=this.valid&&this.cache.front
    // Host image operations can synchronously switch playback or dispose it.
    // A superseded draw must neither write again nor publish its old bounds.
    const token=++this.epoch,domain=this.cache.state
    this.valid=false
    const result=this.cache.draw(frame,this.state,this.render,retained)
    if(token!==this.epoch)return result
    if(!prior||domain!==this.cache.state)this.cropReady=false
    if(result.unchanged)this.skips++
    else{
      const saved=this.cache.front
      // The adaptive live path already clears public surfaces and uploads a
      // crop. Use the same policy for a newly admitted native color snapshot
      // instead of also filling and submitting a second, full-size image.
      // Legacy admission keeps its existing clear and upload policy.
      const covered=retained&&prior&&saved?.picture&&prior.x>=saved.x&&prior.y>=saved.y&&
        prior.x+prior.w<=saved.x+saved.w&&prior.y+prior.h<=saved.y+saved.h
      const useCrop=this.cache.adaptive||(result.hit?prior!==saved||result.distance||this.cropped:covered&&this.cropReady)
      const native=useCrop&&saved?.picture?.data
      if(native&&native.buffer===saved.rgba.buffer&&native.byteLength===saved.rgba.byteLength&&
         typeof this.ctx.clearRect==='function'){
        const {x,y,w,h,picture}=saved
        try{
          // An ordinary canvas may have been completely overwritten. Only
          // an exclusive retained surface can restrict the clear to old ink.
          if(!retained||!prior)this.ctx.clearRect(0,0,eyeLayout.width,eyeLayout.height)
          else if(!covered)this.ctx.clearRect(prior.x,prior.y,prior.w,prior.h)
          if(token!==this.epoch)return result
          this.ctx.putImageData(picture,x,y)
          if(token!==this.epoch)return result
          // A host may exchange ImageData storage after consuming it.
          // Keep only the original, budgeted snapshot in that case.
          if(!native.byteLength){
            this.noPictures=true
            this.cache.clear()
          }else if(picture.data!==native)saved.picture=null
          this.cropped=this.cropReady=true
        }catch(error){
          if(token!==this.epoch)throw error
          this.noPictures=true
          this.invalidate()
          throw error
        }
      }else{
        if(!this.ImageData&&!this.cropped&&prior&&prior===saved&&this.fullData&&this.fullData===this.picture.data)
          this.submitFull(this.fullData)
        else this.upload(saved,!!(prior&&saved&&domain===this.cache.state))
        if(token!==this.epoch)return result
        this.cropped=false
      }
      this.submits++
    }
    this.valid=true
    return result
  }
  submitFull(data){
    const token=this.epoch
    this.ctx.putImageData(this.picture,0,0)
    if(token!==this.epoch)return
    // Unlike immutable saved crops this full image is mutable scratch.
    if(this.delayed||data.byteLength===0)this.picture=null
    this.fullData=this.picture?.data===data?data:null
  }
  upload(saved,partial){
    const token=this.epoch,{width,height}=eyeLayout
    // Explicit opt-in only for hosts with synchronous submission. Some
    // constructors silently copy and some contexts require native ImageData.
    if(this.ImageData){
      try{
        const picture=this.picture??new this.ImageData(this.pixels,width,height)
        if(token!==this.epoch)return
        if(picture.data===this.pixels){
          this.picture=picture
          this.ctx.putImageData(picture,0,0)
          return
        }
      }catch(error){if(token!==this.epoch)throw error}
      this.picture=this.ImageData=null
    }
    // Admitted misses and warm hits have exact bounds. A private full
    // upload can outlive several crop submissions. Cover both its old ink
    // and the new box in one contiguous write, without holding old entries
    // or creating a view for each row. The canvas still gets every pixel.
    const begin=saved?(saved.y*width+saved.x)*4:0
    const end=saved?begin+((saved.h-1)*width+saved.w)*4:this.pixels.byteLength
    let src=this.pixels,offset=0
    if(!this.picture){
      const picture=this.ctx.createImageData(width,height)
      if(token!==this.epoch)return
      this.picture=picture
      partial=false
    }
    const data=this.picture.data
    if(!src.byteLength){
      src=new Uint8ClampedArray(this.wasm.memory.buffer,eyeLayout.rgba,width*height*4)
      partial=false
    }
    if(partial&&data===this.fullData&&ArrayBuffer.isView(data)&&data.BYTES_PER_ELEMENT===1&&
       data.byteLength===src.byteLength&&typeof src.subarray==='function'){
      offset=Math.min(begin,this.fullBegin)
      const stop=Math.max(end,this.fullEnd)
      if(offset||stop<src.byteLength){
        try{
          const view=this.uploadView
          if(!view||view.buffer!==src.buffer||view.byteOffset!==src.byteOffset+offset||view.byteLength!==stop-offset)
            this.uploadView=src.subarray(offset,stop)
          src=this.uploadView
        }
        catch(error){
          if(!(error instanceof RangeError||error?.code==='ENOMEM'||error?.name==='OutOfMemoryError'))throw error
          this.cache.failure(error,'upload view',true)
          offset=0
        }
      }
    }
    data.set(src,offset)
    this.uploadBytes+=src.byteLength
    if(token!==this.epoch)return
    this.submitFull(data)
    if(token!==this.epoch)return
    this.fullBegin=begin;this.fullEnd=end
  }
  invalidate(keepTrial=false){
    this.epoch++
    if(keepTrial)this.cache.evict()
    else this.cache.clear()
    this.picture=this.state=this.pixels=this.box=this.owners=this.uploadView=this.fullData=null
    this.cropped=false
    this.valid=false
  }
  dispose(){
    this.invalidate()
    this.cache.dispose()
    this.ctx=this.wasm=this.ImageData=null
  }
}

// Host methods may themselves be accessors. Check ownership after lookup
// as well as after the call. A successor may already own this same canvas.
function directPut(actor,token,ctx,pic,x,y){
  const put=ctx.putImageData
  if(token!==actor.epoch)return false
  // A host may write beyond the old footprint before reporting failure.
  // Only a completed put can establish bounds for the next partial clear.
  actor.prev=null
  actor.narrow=false
  put.call(ctx,pic,x,y)
  return token===actor.epoch
}

// Native ImageData access can synchronously replace the owner, including
// on the post-upload check. Never debit the successor's cache.
function validateStill(actor,row,rect,token){
  const valid=rect.data.byteLength&&rect.pic.data===rect.data
  if(token!==actor.epoch)return false
  if(!valid){
    actor.saved.buffers.delete(rect.buffer)
    actor.saved[row]=null
    actor.used-=rect.w*rect.h*4
  }
  return true
}

// For a dedicated 480 × 352 stage, never for partially owned / shared surfaces.
// Shrinking to the guarded band clears both old margins once. The band itself
// includes transparent pixels from the full, freshly cleared render.
export class DirectMisa extends Misa360 {
  setLighting(mode){
    if(!Number.isInteger(mode)||mode<0||mode>4095||!this.wasm?.setLightV1)
      throw RangeError('R2 lighting')
    this.wasm.setLightV1(mode)
    this.invalidate()
  }
  configure({turnStrips=false,...options}={}){
    if(typeof turnStrips!=='boolean')throw RangeError('Invalid turn strip mode')
    super.configure(options)
    this.turnStrips=turnStrips
    return this
  }
  stats(){
    return {bytes:this.used,peak:this.peak??0,stripBytes:this.stripBytes,stripPeak:this.stripPeak??0,
      turnStrips:this.turnStrips===true,blocked:!!this.blocked,lastError:this.lastError??null}
  }
  resourceStats(){
    // A moving strip replaces all stills. The fixed upload images and the
    // kernel's own planes are outside the optional cache budget.
    return {bytes:this.used+this.stripBytes,peak:Math.max(this.peak??0,this.stripPeak??0),
      limit:this.liveOnly?(this.turnStrips?stripLimit:0):directLimit,
      blocked:!!this.blocked,disposed:!this.wasm,lastError:this.lastError??null}
  }
  pressure(){
    this.invalidate()
    this.blocked=true
  }
  resume(){
    if(!this.wasm)return false
    this.blocked=false
    return true
  }
  dispose(){
    this.pressure()
    this.wasm=this.liveView=null
  }
  invalidate(){
    // Misa360.resize calls this override during construction.
    super.invalidate()
    this.liveView?.reset()
    this.direct=false
    this.saved=null
    this.clip=-1
    this.used=0
    this.runLength=0
    this.prev=null
    this.recalled=false
    this.pixels=null
    this.bandPic=this.fullPic=this.region=this.box=this.rect=null
    this.narrow=false
    this.resetStrips()
  }
  resetStrips(){
    if(this.strips)this.pic=null
    this.strips=null
    this.stripBytes=0
    this.stripRight=0
  }
  // Each strip is only upload storage. Every turn still projects the exact
  // source row and camera. Keep the width exact so the packed rows can be
  // copied in one operation, with transparent padding above and below.
  paintStrip(ctx,mem,{x,y,w,h}){
    const token=this.epoch,{height,width,packed}=eyeLayout
    // The strip pool replaces the fixed upload buffers. Drop their native
    // storage before requesting the first strip, even on a failed allocation.
    this.pic=this.bandPic=this.fullPic=this.region=null
    const strips=this.strips??=new Map(),bytes=w*height*4
    let strip=strips.get(w)
    if(!strip){
      while(this.stripBytes+bytes>stripLimit){
        const key=strips.keys().next().value
        strips.delete(key)
        this.stripBytes-=key*height*4
      }
      let pic
      try{pic=ctx.createImageData(w,height)}
      catch(error){
        if(token!==this.epoch)throw error
        if(!(error instanceof RangeError||error?.code==='ENOMEM'||error?.name==='OutOfMemoryError'))throw error
        this.lastError=error.message||'ImageData allocation'
        this.resetStrips()
        this.blocked=true
        return false
      }
      if(token!==this.epoch)return false
      mem=this.wasm.memory.buffer
      if(!ArrayBuffer.isView(pic?.data)||pic.data.BYTES_PER_ELEMENT!==1||pic.data.byteLength!==bytes||
         pic.data.buffer.byteLength!==bytes||typeof pic.data.fill!=='function'){
        this.resetStrips()
        this.noStrips=true
        return false
      }
      strip={pic,start:0,end:bytes}
      strips.set(w,strip)
      this.stripBytes+=bytes
      this.stripPeak=Math.max(this.stripPeak??0,this.stripBytes)
    }
    const {pic}=strip,data=pic.data,start=y*w*4,end=start+w*h*4
    if(strip.start<start&&strip.end>strip.start)data.fill(0,strip.start,Math.min(start,strip.end))
    if(token!==this.epoch)return false
    if(strip.end>end)data.fill(0,Math.max(end,strip.start),strip.end)
    if(token!==this.epoch)return false
    if(strip.view?.length!==end-start||strip.view.buffer!==mem)
      strip.view=new Uint8ClampedArray(mem,packed,end-start)
    data.set(strip.view,start)
    if(token!==this.epoch)return false
    strip.start=start;strip.end=end
    // Only the previous footprint can leave pixels outside the new strip.
    // A failed submission must force a full clear on the next paint.
    const left=this.stripLeft,right=this.stripRight
    this.stripRight=0
    this.prev=null
    this.narrow=false
    if(!right||(this.liveCrop&&!this.retained))ctx.clearRect(0,0,width,height)
    else{
      if(left<x)ctx.clearRect(left,0,Math.min(x,right)-left,height)
      if(token!==this.epoch)return false
      if(right>x+w)ctx.clearRect(Math.max(x+w,left),0,right-Math.max(x+w,left),height)
    }
    if(token!==this.epoch)return false
    try{ctx.putImageData(pic,x,0)}
    catch(error){
      if(token!==this.epoch)throw error
      this.resetStrips()
      this.noStrips=true
      throw error
    }
    if(token!==this.epoch)return false
    if(!data.byteLength||pic.data!==data){
      this.resetStrips()
      this.noStrips=true
      return true
    }
    this.pic=pic
    this.stripLeft=x
    this.stripRight=x+w
    return true
  }
  paint(ctx,index,seconds,yaw=0,pitch=0,zoom=1,x=0,y=0){
    if(!this.wasm)throw Error('Disposed direct renderer')
    if(this.width!==480||this.height!==352||x||y||!this.wasm.present){
      this.invalidate()
      return super.paint(ctx,index,seconds,yaw,pitch,zoom,x,y)
    }
    if(ctx!==this.canvas||!this.direct||this.pixels?.buffer!==this.wasm.memory.buffer){
      if(ctx!==this.canvas)this.noStrips=this.noStills=false
      this.invalidate();this.canvas=ctx;this.direct=true
    }
    // A clear may already have presented a newer frame when it returns.
    const token=++this.epoch,k=this.sample(index,seconds,yaw,pitch,zoom),wasm=this.wasm
    const clear=ctx.clearRect,canClear=typeof clear==='function'
    if(token!==this.epoch)return false
    const turning=canClear&&this.turnStrips===true&&!this.delayed&&this.clip===index&&this.scale===zoom&&this.camera!==yaw&&!this.blocked&&!this.noStrips
    // Live crops are upload scratch only. Never reuse a picture as evidence
    // of a pose or skip a render, including on repeated and turning rows.
    const live=canClear&&this.liveCrop&&!this.blocked&&!turning
    if(this.clip!==index||this.camera!==yaw||this.elevation!==pitch||this.scale!==zoom){
      this.clip=index;this.camera=yaw;this.elevation=pitch;this.scale=zoom
      this.runLength=0;this.saved=null;this.used=0
    }else if(canClear&&!this.liveOnly&&!this.blocked&&!this.noStills&&++this.runLength===4&&index!==7){
      // At most 150 exact camera + pose states. A 300-row clip uses the
      // live path to avoid a half-filled cache and irregular presentation.
      this.saved=new Array(150)
      this.saved.buffers=new Set()
    }
    if(!turning&&this.strips)this.resetStrips()
    const row=k-index*150
    let rect=canClear&&this.saved&&this.saved[row],offset=0
    if(rect){
      if(!validateStill(this,row,rect,token))return false
      rect=this.saved[row]
    }
    this.recalled=!!rect
    if(!rect){
      const crop=turning||live||(canClear&&!!this.saved)
      offset=presentEye(wasm,k,yaw,pitch,zoom,crop)
      if(token!==this.epoch)return false
      const mem=wasm.memory.buffer
      if(!this.pixels||this.pixels.buffer!==mem||this.pixels.byteOffset!==eyeLayout.rgba||this.box?.buffer!==mem){
        const pixels=new Uint8ClampedArray(mem,eyeLayout.rgba,eyeLayout.width*eyeLayout.height*4)
        this.box=new Int32Array(mem,eyeLayout.box,4)
        this.pixels=pixels
        this.rect={}
      }
      const bounds=eyeBounds(offset,this.box,this.rect)
      // Even present(false) may return a band. Without a clear operation
      // only the complete, freshly rendered plane can replace old margins.
      if(!canClear)offset=0
      // Saved entries outlive this call and must own their pixels. Only a
      // live frame can borrow the guarded band, packed crop or full plane.
      if(!this.saved&&!turning&&this.liveView?.active){
        const w=offset?bounds.w:this.width,h=offset?bounds.h:this.height
        if(offset&&(live||!this.narrow))clear.call(ctx,0,0,this.width,this.height)
        if(token!==this.epoch)return false
        const bytes=w*h*4,buffer=wasm.memory.buffer
        if(offset){
          if(this.region?.buffer!==buffer||this.region.length!==bytes)
            this.region=new Uint8ClampedArray(buffer,eyeLayout.packed,bytes)
        }else if(this.pixels.buffer!==buffer)this.pixels=new Uint8ClampedArray(buffer,eyeLayout.rgba,bytes)
        if(this.liveView.put(offset?this.region:this.pixels,w,h,offset?bounds.x:0,offset?bounds.y:0,token)){
          if(token!==this.epoch)return false
          this.prev=null
          this.narrow=offset===eyeLayout.packed
          return true
        }
      }
      if(turning&&offset===eyeLayout.box){
        if(this.paintStrip(ctx,mem,bounds))return true
        if(token!==this.epoch)return false
        offset=0
      }else if(offset===eyeLayout.box){
        const {x:left,y:top,w,h}=bounds,bytes=w*h*4
        const prior=live&&!this.delayed&&this.prev
        let pic=prior?.w===w&&prior.h===h&&prior.pic.data?.byteLength===bytes?prior.pic:null
        if(token!==this.epoch)return false
        try{pic??=ctx.createImageData(w,h)}
        catch(error){
          if(token!==this.epoch)throw error
          if(!(error instanceof RangeError||error?.code==='ENOMEM'||error?.name==='OutOfMemoryError'))throw error
          // Crop dimensions are checked. Abandon optional pictures, keep
          // the full live output and don't retry on every following row.
          this.lastError=error.message||'ImageData allocation'
          this.blocked=true
          this.saved=null
          this.used=this.runLength=offset=0
        }
        if(token!==this.epoch)return false
        if(!this.blocked){
          const data=pic.data
          if(token!==this.epoch)return false
          const saved=this.saved
          // Some hosts lend different views of the same native storage.
          // Index each admitted view once. Do not re-read all previous
          // native buffers on every miss. The index dies with its slots.
          const buffer=saved&&ArrayBuffer.isView(data)&&data.byteLength===bytes&&data.buffer
          const unsafe=saved&&(!buffer||buffer.byteLength!==bytes||data!==pic.data||saved.buffers.has(buffer))
          if(token!==this.epoch)return false
          if(unsafe){
            this.noStills=true
            this.saved=null
            this.used=0
          }
          const copy=data.set
          if(token!==this.epoch)return false
          // A getter can renew the fixed heap without replacing the owner.
          if(!this.region||this.region.buffer!==wasm.memory.buffer||this.region.length!==bytes)
            this.region=new Uint8ClampedArray(wasm.memory.buffer,eyeLayout.packed,bytes)
          copy.call(data,this.region)
          if(token!==this.epoch)return false
          rect={left,top,w,h,pic,data,buffer}
          if(this.saved&&this.used+bytes<=directLimit){
            this.saved.buffers.add(buffer)
            this.saved[row]=rect
            this.used+=bytes
            this.peak=Math.max(this.peak??0,this.used)
          }
        }
      }
    }
    if(this.strips)this.resetStrips()
    this.stripRight=0
    if(rect){
      const old=this.prev
      if((live&&!this.retained)||!old||old.left<rect.left||old.top<rect.top||old.left+old.w>rect.left+rect.w||old.top+old.h>rect.top+rect.h)
        clear.call(ctx,0,0,480,352)
      if(token!==this.epoch)return false
      if(!directPut(this,token,ctx,rect.pic,rect.left,rect.top))return false
      if(this.saved?.[row]===rect&&!validateStill(this,row,rect,token))return false
      this.prev=rect
      this.pic=rect.pic
      return true
    }
    const pic=offset?this.bandPic??ctx.createImageData(eyeBand.w,eyeBand.h):
      this.fullPic??ctx.createImageData(480,352)
    if(token!==this.epoch)return false
    // The host can take the image and still throw. Lend this slot again
    // only after the native call returns with its storage intact.
    if(offset)this.bandPic=null
    else this.fullPic=null
    this.pic=null
    const data=pic.data
    if(token!==this.epoch)return false
    const copy=data.set
    if(token!==this.epoch)return false
    const mem=wasm.memory.buffer
    if(offset){
      if(!this.region||this.region.buffer!==mem||this.region.length!==eyeBand.w*eyeBand.h*4)
        this.region=new Uint8ClampedArray(mem,offset,eyeBand.w*eyeBand.h*4)
      copy.call(data,this.region)
    }else{
      if(this.pixels.buffer!==mem)this.pixels=new Uint8ClampedArray(mem,eyeLayout.rgba,480*352*4)
      copy.call(data,this.pixels)
    }
    if(token!==this.epoch)return false
    if(offset&&(!this.narrow||(this.liveCrop&&!this.retained))){
      clear.call(ctx,0,0,480,352)
      if(token!==this.epoch)return false
    }
    if(!directPut(this,token,ctx,pic,offset?eyeBand.x:0,0))return false
    const consumed=this.delayed||pic.data.byteLength===0
    if(token!==this.epoch)return false
    if(!consumed){
      if(offset)this.bandPic=pic
      else this.fullPic=pic
      this.pic=pic
    }
    this.narrow=!!offset
    return true
  }
}
