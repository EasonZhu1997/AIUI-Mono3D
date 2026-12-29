// Fixed 480 × 352 Mono3D viewport. Each instance owns the returned pixels.
export const taichiFPS=30
export const taichiSeconds=315
export const formStarts=Object.freeze([0,10,31,39,63,70,94,114,134,144,168,176,183,193,201,213,227,241,259,267,275,289,297,307])
export function formAt(seconds){
  let i=0
  while(i+1<formStarts.length&&seconds>=formStarts[i+1])i++
  return i
}
export class MisaTaiChi {
  // Set retainsUploads when the host can read an ImageData after put returns.
  constructor(wasm,{retainsUploads=false}={}){
    if(typeof retainsUploads!=='boolean')throw RangeError('Invalid upload lifetime')
    this.retainsUploads=retainsUploads
    this.wasm=wasm
    wasm.init()
    this.epoch=0
    this.invalidate()
  }
  invalidate(){
    this.epoch++
    this.ctx=this.image=this.pixels=null
    this.last=-1
  }
  frame(seconds,degrees=0,scale=141){
    if(!Number.isFinite(seconds)||seconds<0||!Number.isFinite(degrees)||!(scale>0&&scale<=141))
      throw RangeError('Invalid Tai Chi time or camera')
    const index=Math.floor((seconds%taichiSeconds)*taichiFPS+1e-7)%(taichiSeconds*taichiFPS)
    if(this.last!==index||this.angle!==degrees||this.scale!==scale||this.pixels?.buffer!==this.wasm.memory.buffer){
      const yaw=degrees*Math.PI/180
      this.wasm.sample(index)
      const offset=this.wasm.render(Math.cos(yaw),Math.sin(yaw),scale)
      const memory=this.wasm.memory.buffer
      if(this.pixels?.buffer!==memory||this.pixels.byteOffset!==offset)
        this.pixels=new Uint8ClampedArray(memory,offset,480*352*4)
      this.last=index
      this.angle=degrees
      this.scale=scale
    }
    return this.pixels
  }
  paint(ctx,seconds,degrees=0,scale=141){
    // Lend scratch to this draw only. Allocation and upload can fail, or
    // the host can transfer the buffer instead of consuming it in place.
    const token=++this.epoch
    let image=this.ctx===ctx?this.image:null
    this.ctx=this.image=null
    let data=image?.data
    if(token!==this.epoch)return
    if(!data?.byteLength){
      const create=ctx.createImageData
      if(token!==this.epoch)return
      image=create.call(ctx,480,352)
      if(token!==this.epoch)return
      data=image.data
      if(token!==this.epoch)return
    }
    if(data?.byteLength!==480*352*4)throw RangeError('Invalid Tai Chi image')
    if(this.retainsUploads&&typeof WeakSet==='function'){
      this.uploads??=new WeakSet()
      if(this.uploads.has(data.buffer))throw Error('Reused Tai Chi upload storage')
      this.uploads.add(data.buffer)
    }
    // Even a native method lookup can synchronously hide this Page.
    const copy=data.set
    if(token!==this.epoch)return
    const pixels=this.frame(seconds,degrees,scale)
    if(token!==this.epoch)return
    copy.call(data,pixels)
    if(token!==this.epoch)return
    const put=ctx.putImageData
    if(token!==this.epoch)return
    put.call(ctx,image,0,0)
    if(token===this.epoch&&!this.retainsUploads){
      this.ctx=ctx
      this.image=image
    }
  }
}
