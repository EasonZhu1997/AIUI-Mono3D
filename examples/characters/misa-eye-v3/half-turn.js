// Smooth R2 turns. Measure only completed paints, excluding cadence,
// labels and the host flush. The regular DirectMisa bundle is unchanged.
import {DirectMisa} from '../misa-360/direct.js'
import {probeTiming} from '../../../lib/host-capabilities.js'

export class HalfTurnMisa extends DirectMisa {
  constructor(wasm,threshold=26,now=probeTiming(globalThis,false).now){
    if(!Number.isFinite(threshold)||threshold<=0||typeof wasm.turn!=='function')
      throw RangeError('Invalid half-row configuration')
    super(wasm)
    this.threshold=threshold
    this.now=now
    // The original Wasm exports are immutable. Keep the live dispatch
    // private to this actor, and never substitute a cache admission.
    this.wasm={...wasm,present:(row,a,b,c,d,z,save)=>
      this.half&&this.liveOnly&&!save?wasm.turn(row,a,b,c,d,z):wasm.present(row,a,b,c,d,z,save)}
  }
  invalidate(){
    super.invalidate()
    this.half=false
    this.votes=0
    this.retryLimit=null
    this.switched=null
    this.costs=[]
  }
  paintTurn(ctx,index,seconds,yaw,zoom,moving){
    const live=!!moving&&typeof ctx.clearRect==='function'
    if(live!==!!this.liveOnly){
      this.invalidate()
      this.liveOnly=live
    }
    if(!live)return this.paint(ctx,index,seconds,yaw,0,zoom)
    const start=this.now()
    const painted=this.paint(ctx,index,seconds,yaw,0,zoom)
    if(!painted)return painted
    const end=this.now(),cost=end-start
    const samples=this.costs
    if(!Number.isFinite(cost)||cost<0||this.switched!==null&&start<this.switched){
      this.votes=samples.length=0
      this.switched=null
      return painted
    }
    if(this.half&&this.switched===null)this.switched=start
    // Count sustained evidence, not the magnitude of occasional stalls.
    // Leave a 4 ms dead band (narrower for very small custom thresholds).
    const size=this.half?32:16
    const fast=this.threshold-Math.min(4,this.threshold/4)
    samples.push(cost)
    this.votes+=this.half?cost<fast:cost>this.threshold
    if(samples.length>size){
      const old=samples.shift()
      this.votes-=this.half?old<fast:old>this.threshold
    }
    if(samples.length===size&&this.votes>=size*7/8){
      const age=this.switched===null?Infinity:end-this.switched
      if(this.half){
        if(age<1500)return painted
        // If full rows failed immediately, the same cheap half rows are
        // weak evidence. Require a further improvement or a sparse retry.
        if(this.retryLimit!==null&&age<30000){
          let better=0
          for(const ms of samples)if(ms<=this.retryLimit)better++
          if(better<28)return painted
        }
        const sorted=samples.slice().sort((a,b)=>a-b)
        this.retryLimit=(sorted[15]+sorted[16])/2-1
      }else if(age>=1500)this.retryLimit=null
      this.half=!this.half
      this.switched=end
      this.votes=samples.length=0
    }
    return painted
  }
}
