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
  constructor(wasm){
    this.wasm=wasm
    wasm.init()
    this.pixels=null
    this.last=-1
  }
  frame(seconds,degrees=0,scale=141){
    if(!Number.isFinite(seconds)||seconds<0||!Number.isFinite(degrees)||!(scale>0&&scale<=141))
      throw RangeError('Invalid Tai Chi time or camera')
    const index=Math.floor((seconds%taichiSeconds)*taichiFPS+1e-7)%(taichiSeconds*taichiFPS)
    if(this.last!==index||this.angle!==degrees||this.scale!==scale){
      const yaw=degrees*Math.PI/180
      this.wasm.sample(index)
      const offset=this.wasm.render(Math.cos(yaw),Math.sin(yaw),scale)
      if(!this.pixels)this.pixels=new Uint8ClampedArray(this.wasm.memory.buffer,offset,480*352*4)
      this.last=index
      this.angle=degrees
      this.scale=scale
    }
    return this.pixels
  }
  paint(ctx,seconds,degrees=0,scale=141){
    if(this.ctx!==ctx){
      this.ctx=ctx
      this.image=ctx.createImageData(480,352)
    }
    this.image.data.set(this.frame(seconds,degrees,scale))
    ctx.putImageData(this.image,0,0)
  }
}
