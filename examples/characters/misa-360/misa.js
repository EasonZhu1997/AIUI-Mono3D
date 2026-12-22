// Full orbit rendering, in radians. Each instance owns its Wasm frame and depth buffers.
export const motions360=Object.freeze(['Hello','March','Target','Knee','Curl','Open','Jog','Easy'])
export const duration360=i=>i===7?5:2.5
export class Misa360 {
  constructor(wasm,width=480,height=352){
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||width>480||height<1||height>352)
      throw RangeError('Expected 1–480 × 1–352')
    wasm.init()
    this.wasm=wasm
    this.width=width
    this.height=height
    this.canvas=null
    this.pixels=null
  }
  frame(index,seconds,yaw=0,pitch=0,zoom=1){
    if(!Number.isInteger(index)||index<0||index>=motions360.length||!Number.isFinite(seconds)||seconds<0||
      !Number.isFinite(yaw)||!Number.isFinite(pitch)||!Number.isFinite(zoom)||zoom<=0||zoom>4)
      throw RangeError('Invalid clip, time, camera or zoom')
    const n=index===7?300:150
    const k=index*150+Math.floor(seconds%duration360(index)*60+1e-6)%n
    const p=this.wasm.render(k,Math.cos(yaw),Math.sin(yaw),Math.cos(pitch),Math.sin(pitch),zoom,this.width,this.height)
    if(!this.pixels)this.pixels=new Uint8ClampedArray(this.wasm.memory.buffer,p,this.width*this.height*4)
    return this.pixels
  }
  paint(ctx,index,seconds,yaw=0,pitch=0,zoom=1,x=0,y=0){
    if(this.canvas!==ctx){
      this.pic=ctx.createImageData(this.width,this.height)
      this.canvas=ctx
    }
    this.pic.data.set(this.frame(index,seconds,yaw,pitch,zoom))
    ctx.putImageData(this.pic,x,y)
  }
}
