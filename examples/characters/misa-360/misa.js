// Full orbit rendering, in radians. Each instance owns its Wasm frame and depth buffers.
export const motions360=Object.freeze(['Hello','March','Target','Knee','Curl','Open','Jog','Easy'])
export const duration360=i=>i===7?5:2.5
export class Misa360 {
  constructor(wasm,width=480,height=352){
    wasm.init()
    this.wasm=wasm
    this.reuse=false
    this.sharedUpload=false
    this.resize(width,height)
  }
  resize(width,height){
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||width>480||height<1||height>352)
      throw RangeError('Expected 1–480 × 1–352')
    this.width=width
    this.height=height
    this.pixels=null
    this.invalidate()
  }
  invalidate(){
    this.canvas=null
    this.pic=null
    this.valid=false
  }
  configure({reuse=false,sharedUpload=false}={}){
    if(typeof reuse!=='boolean'||typeof sharedUpload!=='boolean')
      throw RangeError('Invalid reuse or upload mode')
    this.invalidate()
    this.reuse=reuse
    this.sharedUpload=sharedUpload
    return this
  }
  sample(index,seconds,yaw,pitch,zoom){
    if(!Number.isInteger(index)||index<0||index>=motions360.length||!Number.isFinite(seconds)||seconds<0||
      !Number.isFinite(yaw)||!Number.isFinite(pitch)||!Number.isFinite(zoom)||zoom<=0||zoom>4)
      throw RangeError('Invalid clip, time, camera or zoom')
    return index*150+Math.floor(seconds%duration360(index)*60+1e-6)%(index===7?300:150)
  }
  raster(k,yaw,pitch,zoom){
    this.valid=false
    const a=Math.cos(yaw),b=Math.sin(yaw),c=Math.cos(pitch),d=Math.sin(pitch)
    const p=this.wasm.render(k,a,b,c,d,zoom,this.width,this.height)
    const mem=this.wasm.memory.buffer,n=this.width*this.height*4
    if(!this.pixels||this.pixels.buffer!==mem||this.pixels.byteOffset!==p||this.pixels.length!==n)
      this.pixels=new Uint8ClampedArray(mem,p,n)
    return this.pixels
  }
  frame(index,seconds,yaw=0,pitch=0,zoom=1){
    // Public frame views are mutable. Never treat one as a retained paint.
    return this.raster(this.sample(index,seconds,yaw,pitch,zoom),yaw,pitch,zoom)
  }
  paint(ctx,index,seconds,yaw=0,pitch=0,zoom=1,x=0,y=0){
    const k=this.sample(index,seconds,yaw,pitch,zoom)
    // Ink copies putImageData synchronously. Reuse the upload allocation across
    // alternating canvases, never the assumption that the target is still valid.
    const changed=this.canvas!==ctx
    if(changed)this.valid=false
    const shared=changed&&this.sharedUpload&&this.pic!=null
    if((changed&&!shared)||this.imageW!==this.width||this.imageH!==this.height){
      this.valid=false
      this.pic=ctx.createImageData(this.width,this.height)
      this.canvas=ctx
      this.imageW=this.width;this.imageH=this.height
    }
    const hit=this.reuse&&this.valid&&this.last===k&&this.yaw===yaw&&this.pitch===pitch&&
      this.zoom===zoom&&this.left===x&&this.top===y
    this.valid=false
    if(!hit)this.pic.data.set(this.raster(k,yaw,pitch,zoom))
    // Canvas Boost clears before draw. Submit even on a hit or a restored canvas can go blank.
    if(shared){
      try{ctx.putImageData(this.pic,x,y)}
      catch{
        // Hosts with context-local ImageData get a native replacement.
        this.sharedUpload=false
        this.pic=ctx.createImageData(this.width,this.height)
        this.pic.data.set(this.pixels)
        ctx.putImageData(this.pic,x,y)
      }
      this.canvas=ctx
    }else ctx.putImageData(this.pic,x,y)
    this.last=k;this.yaw=yaw;this.pitch=pitch;this.zoom=zoom
    this.left=x;this.top=y
    this.valid=this.reuse
    return !hit
  }
}
