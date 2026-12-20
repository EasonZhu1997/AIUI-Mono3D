import {exercise} from './misa-motion.js'
import {transform} from '../../../lib/matrix.js'

export class Misa{
  constructor(wasm,ctx){
    this.wasm=wasm
    const r=wasm.init(),mem=wasm.memory.buffer
    this.rest=Array.from({length:26},(_,k)=>new Float32Array(mem,r+48*k,12))
    this.rig=new Float32Array(mem,4096,313)
    this.cam=new Float32Array(mem,5400,12)
    this.rail=new Float32Array(mem,5504,12)
    this.width=202;this.height=258
    this.pic=ctx.createImageData(this.width,this.height)
    const pixels=this.pic.data
    this.dest=new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength)
    this.source=new Uint8Array(mem,960000,this.width*this.height*4)
    this.center=transform()
    this.views=[transform(0,0,0,0,-.14),transform(),transform(0,0,0,0,.38)]
    this.empty=transform(0,-4,0)
    this.frame=0
  }
  paint(ctx,index,time,camera=this.center){
    if(!Number.isInteger(index)||index<0||index>2||!Number.isFinite(time)||time<0)
      throw new RangeError('Expected a warm-up index (0–2) and non-negative seconds')
    // This front-facing mesh is only authored for a small angular window.
    // Show the centered exercise until the user looks back into that window.
    const z=camera?.[10]
    if(!(z>0&&Math.abs(camera[2])<.289*z&&Math.abs(camera[6])<.215*z))camera=this.center
    const w=this.width,h=this.height
    const raised=index===2
    const cx=240,cy=171,lens=498
    const left=Math.max(0,Math.min(480-w,Math.round(cx-lens*camera[2]/camera[10]-w/2)))
    const top=Math.max(0,Math.min(352-h,Math.round(cy+lens*camera[6]/camera[10]-h/2)))
    const view=this.views[index]
    exercise(this.rest,this.rig,index,time,view)
    this.rail.set(raised?view:this.empty)
    this.cam.set(camera)
    this.wasm.skin(cx-left,cy-top,lens,1.46,5.08,-.08)
    this.wasm.draw(w,h)
    this.dest.set(this.source)
    ctx.fillStyle='#000000';ctx.fillRect(0,0,480,352)
    ctx.putImageData(this.pic,left,top)
    this.frame++
  }
}
