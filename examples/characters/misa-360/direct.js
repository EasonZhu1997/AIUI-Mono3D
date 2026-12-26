import {Misa360} from './misa.js'

// For a dedicated 480 × 352 stage, never for partially owned / shared surfaces.
// Shrinking to the guarded band clears both old margins once. The band itself
// includes transparent pixels from the full, freshly cleared render.
export class DirectMisa extends Misa360 {
  invalidate(){
    super.invalidate()
    this.direct=false
    this.saved=null
    this.clip=-1
    this.used=0
    this.runLength=0
    this.prev=null
    this.recalled=false
    this.pixels=null
    this.bandPic=this.fullPic=this.region=null
    this.narrow=false
  }
  paint(ctx,index,seconds,yaw=0,pitch=0,zoom=1,x=0,y=0){
    if(this.width!==480||this.height!==352||x||y||!this.wasm.present){
      this.invalidate()
      return super.paint(ctx,index,seconds,yaw,pitch,zoom,x,y)
    }
    if(ctx!==this.canvas||!this.direct){this.invalidate();this.canvas=ctx;this.direct=true}
    const k=this.sample(index,seconds,yaw,pitch,zoom),wasm=this.wasm
    if(this.clip!==index||this.camera!==yaw||this.elevation!==pitch||this.scale!==zoom){
      this.clip=index;this.camera=yaw;this.elevation=pitch;this.scale=zoom
      this.runLength=0;this.saved=null;this.used=0
    }else if(!this.liveOnly&&++this.runLength===4&&index!==7){
      // At most 150 exact camera + pose states. A 300-row clip uses the
      // live path to avoid a half-filled cache and irregular presentation.
      this.saved=new Array(150)
    }
    const row=k-index*150
    let rect=this.saved&&this.saved[row],offset=0
    this.recalled=!!rect
    if(!rect){
      offset=wasm.present(k,Math.cos(yaw),Math.sin(yaw),Math.cos(pitch),Math.sin(pitch),zoom,!!this.saved)
      const mem=wasm.memory.buffer
      if(!this.pixels||this.pixels.buffer!==mem||this.pixels.length!==480*352*4)
        this.pixels=new Uint8ClampedArray(mem,960000,480*352*4)
      if(offset===74000){
        const box=new Int32Array(mem,74000,4)
        const left=box[0],top=box[1],w=box[2],h=box[3],bytes=w*h*4
        const pic=ctx.createImageData(w,h)
        pic.data.set(new Uint8ClampedArray(mem,2540000,bytes))
        rect={left,top,w,h,pic}
        if(this.used+bytes<=32*1024*1024){
          this.saved[row]=rect
          this.used+=bytes
        }
      }
    }
    if(rect){
      const old=this.prev
      if(!old||old.left<rect.left||old.top<rect.top||old.left+old.w>rect.left+rect.w||old.top+old.h>rect.top+rect.h)
        ctx.clearRect(0,0,480,352)
      this.prev=rect
      this.pic=rect.pic
      ctx.putImageData(rect.pic,rect.left,rect.top)
      this.narrow=false
      return true
    }
    this.prev=null
    const pixels=this.pixels
    if(offset){
      if(!this.narrow)ctx.clearRect(0,0,480,352)
      if(!this.bandPic)this.bandPic=ctx.createImageData(192,352)
      if(!this.region||this.region.buffer!==pixels.buffer)
        this.region=new Uint8ClampedArray(pixels.buffer,offset,192*352*4)
      this.pic=this.bandPic
      this.pic.data.set(this.region)
      ctx.putImageData(this.pic,144,0)
    }else{
      if(!this.fullPic)this.fullPic=ctx.createImageData(480,352)
      this.pic=this.fullPic
      this.pic.data.set(pixels)
      ctx.putImageData(this.pic,0,0)
    }
    this.narrow=!!offset
    return true
  }
}
